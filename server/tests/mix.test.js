const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { root, fakeIo, fakeSocket, videoId } = require('./helpers');

const rs = require(path.join(root, 'services/roomService'));
const ctl = require(path.join(root, 'controllers/roomController'));
const mix = require(path.join(root, 'services/mixService'));

const AUTOMATION = {
    volume: { shape: 'smooth_crossfade', lane: { out: [[0, 1], [1, 0]], in: [[0, 0], [1, 1]] } },
    eq: { shape: 'none', low: { out: [[0, 1], [1, 1]], in: [[0, 1], [1, 1]] } },
    filter: { shape: 'none', outType: null, inType: null, lane: { out: [[0, 1], [1, 1]], in: [[0, 1], [1, 1]] } },
    effect: { shape: 'none' }
};
const resolved = (extra = {}) => ({ preset: 'fade', automation: AUTOMATION, length: 8, introSkip: 0, ...extra });

let roomCounter = 0;
/** A room with the DJ playing one track and `queued` tracks waiting. */
const setupRoom = async (queued = 2) => {
    const roomId = `room-${++roomCounter}`;
    const io = fakeIo();
    const dj = fakeSocket('dj');
    await rs.createRoom(roomId, 'dj', 'Room', 'default');
    const playing = videoId();
    await ctl.handlePlayVideo(io, dj, { roomId, videoId: playing });
    const queue = [];
    for (let i = 0; i < queued; i++) {
        const id = videoId();
        await rs.addToQueue(roomId, id);
        queue.push(id);
    }
    return { roomId, io, dj, playing, queue };
};

test('rooms start with mix defaults; tracks get uids and a deck', async () => {
    const { roomId } = await setupRoom();
    const room = await rs.getRoom(roomId);
    assert.equal(room.mixSettings.mode, 'off');
    assert.equal(room.currentVideo.deck, 0);
    assert.ok(room.currentVideo.uid);
    assert.ok(room.queue.every(q => q.uid));
});

test('only the DJ can change mix settings', async () => {
    const { roomId, io, dj } = await setupRoom();
    await ctl.handleUpdateMixSettings(io, fakeSocket('someone'), { roomId, settings: { mode: 'automix' } });
    assert.equal((await rs.getRoom(roomId)).mixSettings.mode, 'off');
    await ctl.handleUpdateMixSettings(io, dj, { roomId, settings: { mode: 'crossfade', crossfadeSeconds: 40 } });
    assert.deepEqual(io.lastRoomState().mixSettings, { mode: 'crossfade', crossfadeSeconds: 12, mixEnabled: true });
});

test('custom transitions are validated and stored on queue items', async () => {
    const { roomId, io, dj } = await setupRoom();
    const [, second] = (await rs.getRoom(roomId)).queue;
    await ctl.handleSetTransitions(io, dj, {
        roomId,
        transitions: {
            [second.uid]: { preset: 'blend', automation: AUTOMATION, bars: 8, introSkip: 5 },
            unknown: { preset: 'fade', automation: AUTOMATION }
        }
    });
    const stored = io.lastRoomState().queue[1].transition;
    assert.equal(stored.preset, 'blend');
    assert.equal(stored.bars, 8);
    assert.equal(stored.introSkip, 5);
    assert.deepEqual(stored.automation.volume.lane.out, [[0, 1], [1, 0]]);
    // Missing lanes fall back to flat
    assert.deepEqual(stored.automation.eq.mid, { out: [[0, 1], [1, 1]], in: [[0, 1], [1, 1]] });
});

test('automation sanitizing clamps, sorts and caps points; rejects bad enums', () => {
    const a = mix.sanitizeAutomation({
        volume: { shape: 'nonsense', lane: { out: [[1, 2], [0, -1], 'x', [0.5]], in: Array.from({ length: 50 }, (_, i) => [i / 49, 0.5]) } },
        filter: { shape: 'lpf_in', outType: 'bandpass', inType: 'lowpass' }
    });
    assert.equal(a.volume.shape, 'custom');
    // Sorted and clamped; outside the blend tracks play as they are, so `out` starts and `in` ends at 1
    assert.deepEqual(a.volume.lane.out, [[0, 1], [1, 1]]);
    assert.equal(a.volume.lane.in.length, 32);
    assert.deepEqual(a.volume.lane.in[31], [1, 1]);
    assert.equal(a.filter.outType, null);
    assert.equal(a.filter.inType, 'lowpass');
    assert.equal(a.effect.shape, 'none');
    assert.equal(mix.sanitizeTransition({ preset: 'fade' }), null, 'automation is required');
    assert.equal(mix.sanitizeTransition({ preset: 'wobble', automation: AUTOMATION }), null);
});

test('cue points: relative ones may reach into the silence; start positions are absolute', () => {
    assert.equal(mix.sanitizeTransition({ preset: 'fade', automation: AUTOMATION, outroTrim: -90 }).outroTrim, -64);
    assert.equal(mix.sanitizeTransition({ preset: 'fade', automation: AUTOMATION, introSkip: 12.34567 }).introSkip, 12.346);
    assert.equal(mix.sanitizeResolvedTransition(resolved({ introSkip: 400 })).introSkip, 400);
    assert.equal(mix.sanitizeResolvedTransition(resolved({ introSkip: -4 })).introSkip, -4);
});

test('lengths in steps of a beat, long slow blends and effect settings survive', () => {
    const stored = (extra) => mix.sanitizeTransition({ preset: 'echo', automation: AUTOMATION, ...extra });
    assert.equal(stored({ bars: 2.25 }).bars, 2.25);
    assert.equal(stored({ bars: 0.1 }).bars, 0.25);
    assert.equal(stored({ bars: 99 }).bars, undefined);
    assert.equal(mix.sanitizeResolvedTransition(resolved({ length: 48 })).length, 48);
    assert.equal(stored({ fromVideoId: 'dQw4w9WgXcQ' }).fromVideoId, 'dQw4w9WgXcQ');
    assert.equal(stored({ fromVideoId: '<script>' }).fromVideoId, undefined);

    const effect = (e) => mix.sanitizeAutomation({ ...AUTOMATION, effect: e }).effect;
    assert.deepEqual(effect({ shape: 'echo_out', start: 0.5, beats: 0.75 }), { shape: 'echo_out', start: 0.5, beats: 0.75 });
    assert.deepEqual(effect({ shape: 'brake', start: 7, beats: 3 }), { shape: 'brake', start: 0.95 });
    assert.deepEqual(effect({ shape: 'none', start: 0.5 }), { shape: 'none' });
});

test('track meta: DJ tags BPM / key; invalid values are ignored', async () => {
    const { roomId, io, dj } = await setupRoom();
    const room = await rs.getRoom(roomId);
    await ctl.handleSetTrackMeta(io, dj, { roomId, uid: room.currentVideo.uid, bpm: 128, key: '8A' });
    assert.equal(io.lastRoomState().currentVideo.bpm, 128);
    assert.equal(io.lastRoomState().currentVideo.key, '8A');
    assert.equal(await rs.setTrackMeta(roomId, room.queue[0].uid, { key: 'H#' }), null);
});

test('start_transition schedules the next track on the other deck', async () => {
    const { roomId, io, dj, playing, queue } = await setupRoom();
    const startAt = Date.now() + 1500;
    await ctl.handleStartTransition(io, dj, { roomId, fromVideoId: playing, startAt, transition: resolved({ introSkip: 3 }) });
    const room = io.lastRoomState();
    assert.equal(room.currentVideo.videoId, queue[0]);
    assert.equal(room.currentVideo.deck, 1);
    assert.equal(room.currentVideo.position, 3);
    assert.equal(room.currentVideo.startedAt, startAt);
    assert.equal(room.transition.from.videoId, playing);
    assert.equal(room.transition.toUid, room.currentVideo.uid);
    assert.equal(room.transition.endsAt, startAt + 8000);
    assert.equal(room.transition.spec.automation.volume.shape, 'smooth_crossfade');
    assert.equal(room.queue.length, 1);
});

test('start_transition is rejected for the wrong track, a non-DJ, or mid-blend', async () => {
    const { roomId, io, dj, playing } = await setupRoom();
    const before = io.emitted.length;
    await ctl.handleStartTransition(io, dj, { roomId, fromVideoId: 'zzzzzzzzzzz', startAt: Date.now(), transition: resolved() });
    await ctl.handleStartTransition(io, fakeSocket('other'), { roomId, fromVideoId: playing, startAt: Date.now(), transition: resolved() });
    assert.equal(io.emitted.length, before);

    await ctl.handleStartTransition(io, dj, { roomId, fromVideoId: playing, startAt: Date.now() + 1000, transition: resolved() });
    const after = io.emitted.length;
    const next = io.lastRoomState().currentVideo.videoId;
    await ctl.handleStartTransition(io, dj, { roomId, fromVideoId: next, startAt: Date.now() + 1000, transition: resolved() });
    assert.equal(io.emitted.length, after, 'second blend during an active one');
});

test('start time is clamped into the scheduling window', async () => {
    const { roomId, io, dj, playing } = await setupRoom();
    const t0 = Date.now();
    await ctl.handleStartTransition(io, dj, { roomId, fromVideoId: playing, startAt: t0 + 60_000, transition: resolved({ length: 0 }) });
    const { transition } = io.lastRoomState();
    assert.ok(transition.startAt >= t0 + 400 && transition.startAt <= Date.now() + 6000);
    assert.equal(transition.endsAt, transition.startAt);
});

test('a stale "ended" from the outgoing deck does not skip the new track', async () => {
    const { roomId, io, dj, playing, queue } = await setupRoom();
    await ctl.handleStartTransition(io, dj, { roomId, fromVideoId: playing, startAt: Date.now() + 1000, transition: resolved() });
    await ctl.handleVideoEnded(io, dj, { roomId, videoId: playing });
    assert.equal((await rs.getRoom(roomId)).currentVideo.videoId, queue[0]);
});

test('pausing mid-blend cancels it; skipping keeps the deck', async () => {
    const { roomId, io, dj, playing } = await setupRoom();
    await ctl.handleStartTransition(io, dj, { roomId, fromVideoId: playing, startAt: Date.now() + 1000, transition: resolved() });
    await ctl.handlePauseVideo(io, dj, { roomId, position: 4 });
    assert.equal(io.lastRoomState().transition, null);
    const deck = io.lastRoomState().currentVideo.deck;
    await ctl.handlePlayNext(io, dj, { roomId });
    assert.equal(io.lastRoomState().currentVideo.deck, deck);
});

test('analysis attaches to matching tracks and only fills untagged BPM / key', async () => {
    const { roomId, queue } = await setupRoom();
    const room = await rs.getRoom(roomId);
    await rs.setTrackMeta(roomId, room.queue[0].uid, { bpm: 99 });
    assert.deepEqual(rs.pendingAnalysis(await rs.getRoom(roomId)).sort(), [room.currentVideo.videoId, ...queue].sort());

    const summary = { duration: 200, audioStart: 0.4, audioEnd: 196.2, bpm: 124, beatOffset: 0.21, key: 'F#m' };
    const updated = await rs.applyAnalysis(roomId, queue[0], summary);
    assert.equal(updated.queue[0].bpm, 99, 'hand-tagged BPM kept');
    assert.equal(updated.queue[0].key, 'F#m');
    assert.deepEqual(updated.queue[0].analysis, summary);
    assert.ok(!rs.pendingAnalysis(updated).includes(queue[0]));
    assert.equal(await rs.applyAnalysis(roomId, 'zzzzzzzzzzz', summary), null);
});

test('concurrent mutations of one room never overwrite each other', async () => {
    const { roomId } = await setupRoom(0);
    // add_to_queue waits on a (slow) YouTube lookup while the DJ changes mix settings
    // and an analysis result lands — all three must survive.
    const slowId = videoId();
    const realFetch = global.fetch;
    global.fetch = async (url, opts) => {
        if (String(url).includes(slowId)) await new Promise(r => setTimeout(r, 150));
        return realFetch(url, opts);
    };
    try {
        const room = await rs.getRoom(roomId);
        const summary = { duration: 100, audioStart: 0, audioEnd: 99, bpm: 120, beatOffset: 0, key: 'Am' };
        await Promise.all([
            rs.addToQueue(roomId, slowId),
            rs.updateMixSettings(roomId, { mode: 'crossfade' }),
            rs.applyAnalysis(roomId, room.currentVideo.videoId, summary),
            ...Array.from({ length: 5 }, () => rs.addToQueue(roomId, videoId()))
        ]);
    } finally {
        global.fetch = realFetch;
    }
    const after = await rs.getRoom(roomId);
    assert.equal(after.mixSettings.mode, 'crossfade', 'mix settings kept');
    assert.equal(after.queue.length, 6, 'every queued track kept');
    assert.ok(after.queue.some(q => q.videoId === slowId));
    assert.equal(after.currentVideo.analysis.bpm, 120, 'analysis kept');
});

test('a failing mutation does not block the next ones on that room', async () => {
    const { roomId } = await setupRoom(0);
    await assert.rejects(rs.setTransitions(roomId, { get x() { throw new Error('boom'); } }).then(() => { throw new Error('boom'); }));
    const updated = await rs.updateMixSettings(roomId, { mode: 'gapless' });
    assert.equal(updated.mixSettings.mode, 'gapless');
});

// --- Tempo ramps (beat-matching) ---

test('set_tempo ramps the current track; pause / seek drop it; a mix carries it out', async () => {
    const { roomId, io, dj, playing } = await setupRoom();
    const { uid } = (await rs.getRoom(roomId)).currentVideo;
    const at = Date.now() + 2000;
    await ctl.handleSetTempo(io, dj, { roomId, uid, at, length: 20, rate: 100 / 90 });
    const { tempo } = io.lastRoomState().currentVideo;
    assert.equal(tempo.at, at);
    assert.equal(tempo.length, 20);
    assert.ok(Math.abs(tempo.rate - 100 / 90) < 1e-6);

    // A second ramp on the same timeline is refused
    const before = io.emitted.length;
    await ctl.handleSetTempo(io, dj, { roomId, uid, at, length: 4, rate: 1.05 });
    assert.equal(io.emitted.length, before);

    // The mix keeps the outgoing track's ramp
    await ctl.handleStartTransition(io, dj, { roomId, fromVideoId: playing, startAt: Date.now() + 1000, transition: resolved() });
    const room = io.lastRoomState();
    assert.equal(room.transition.from.tempo.length, 20);
    assert.equal(room.currentVideo.tempo, undefined);

    // Pause / seek start a normal-speed timeline
    const fresh = await setupRoom();
    const freshUid = (await rs.getRoom(fresh.roomId)).currentVideo.uid;
    await ctl.handleSetTempo(fresh.io, fresh.dj, { roomId: fresh.roomId, uid: freshUid, at: Date.now() + 1000, length: 8, rate: 1.04 });
    await ctl.handleSeekVideo(fresh.io, fresh.dj, { roomId: fresh.roomId, position: 30 });
    assert.equal(fresh.io.lastRoomState().currentVideo.tempo, undefined);
    await ctl.handleSetTempo(fresh.io, fresh.dj, { roomId: fresh.roomId, uid: freshUid, at: Date.now() + 1000, length: 8, rate: 1.04 });
    await ctl.handlePauseVideo(fresh.io, fresh.dj, { roomId: fresh.roomId, position: 35 });
    assert.equal(fresh.io.lastRoomState().currentVideo.tempo, undefined);
});

test('set_tempo is validated: DJ only, current uid, ±16%, scheduling window', async () => {
    const { roomId, io, dj } = await setupRoom();
    const { uid } = (await rs.getRoom(roomId)).currentVideo;
    const before = io.emitted.length;
    await ctl.handleSetTempo(io, fakeSocket('other'), { roomId, uid, at: Date.now() + 1000, length: 8, rate: 1.05 });
    await ctl.handleSetTempo(io, dj, { roomId, uid: 'nope', at: Date.now() + 1000, length: 8, rate: 1.05 });
    await ctl.handleSetTempo(io, dj, { roomId, uid, at: Date.now() + 1000, length: 8, rate: 1.3 });
    await ctl.handleSetTempo(io, dj, { roomId, uid, at: Date.now() + 1000, length: -1, rate: 1.05 });
    await ctl.handleSetTempo(io, dj, { roomId, uid, at: Date.now() + 1000, length: 8, rate: 'fast' });
    assert.equal(io.emitted.length, before);

    const t0 = Date.now();
    await ctl.handleSetTempo(io, dj, { roomId, uid, at: t0 + 600_000, length: 999, rate: 0.9 });
    const { tempo } = io.lastRoomState().currentVideo;
    assert.ok(tempo.at >= t0 + 400 && tempo.at <= Date.now() + 6000);
    assert.equal(tempo.length, 120);
});

test('stored transitions keep their tempo match settings', () => {
    const spec = mix.sanitizeTransition({
        preset: 'blend', automation: AUTOMATION, bars: 8, outroTrim: 0, introSkip: 0, tempo: { rampBars: 16, holdBars: 2 }
    });
    assert.deepEqual(spec.tempo, { rampBars: 16, holdBars: 2 });
    assert.deepEqual(mix.sanitizeTransition({ preset: 'blend', automation: AUTOMATION, tempo: { rampBars: 16, holdBars: 0 } }).tempo, { rampBars: 16 });
    assert.equal(mix.sanitizeTransition({ preset: 'blend', automation: AUTOMATION, tempo: { rampBars: 3 } }).tempo, undefined);
});

// --- Armed mixes: the DJ's client plans, the server starts them on time ---

const wait = (ms) => new Promise(r => setTimeout(r, ms));

/** What the DJ's client sends for the mix into the next track, `inMs` from now. */
const planFor = async (roomId, inMs, extra = {}) => {
    const { currentVideo, queue } = await rs.getRoom(roomId);
    return {
        id: 'plan-1', fromUid: currentVideo.uid, startedAt: currentVideo.startedAt, toUid: queue[0].uid,
        startAt: Date.now() + inMs, tempo: null, transition: resolved(), ...extra
    };
};

test('an armed mix starts on time without the DJ doing anything more', async () => {
    const { roomId, io, dj, queue } = await setupRoom();
    const plan = await planFor(roomId, 2300);
    await ctl.handlePlanMix(io, dj, { roomId, plan });
    const armed = io.lastRoomState().mixPlan;
    assert.deepEqual(armed, {
        id: 'plan-1', fromUid: plan.fromUid, toUid: plan.toUid, startedAt: plan.startedAt, startAt: plan.startAt, tempoAt: null, now: false
    });

    await wait(450); // it goes on screen 2 s before it starts
    const room = io.lastRoomState();
    assert.equal(room.currentVideo.videoId, queue[0]);
    assert.equal(room.transition.startAt, plan.startAt, 'exactly when it was planned');
    assert.equal(room.currentVideo.startedAt, plan.startAt);
    assert.equal(room.mixPlan, null);
    assert.equal(room.transition.undo, undefined, 'kept to the server');
    assert.ok(io.emitted.some(e => e.event === 'message' && /^Mixing into/.test(e.data.text)));
});

test('an armed mix applies its tempo ramp first, then starts', async () => {
    const { roomId, io, dj } = await setupRoom();
    const now = Date.now();
    const tempo = { at: now + 2200, length: 3, rate: 1.05 };
    await ctl.handlePlanMix(io, dj, { roomId, plan: await planFor(roomId, 2500, { tempo }) });
    assert.equal(io.lastRoomState().mixPlan.tempoAt, tempo.at);
    await wait(350);
    assert.deepEqual(io.lastRoomState().currentVideo.tempo, tempo);
    assert.equal(io.lastRoomState().mixPlan.id, 'plan-1', 'still armed');
    await wait(350);
    assert.deepEqual(io.lastRoomState().transition.from.tempo, tempo);
});

test('changing the mix settings or the next transition voids the armed mix', async () => {
    const { roomId, io, dj } = await setupRoom();
    const [next, later] = (await rs.getRoom(roomId)).queue;
    const arm = async () => {
        await ctl.handlePlanMix(io, dj, { roomId, plan: await planFor(roomId, 60_000) });
        assert.ok(io.lastRoomState().mixPlan);
    };
    const set = (uid) => ctl.handleSetTransitions(io, dj, { roomId, transitions: { [uid]: { preset: 'cut', automation: AUTOMATION, bars: 1 } } });

    await arm();
    await set(later.uid);
    assert.ok(io.lastRoomState().mixPlan, 'about another track');
    await set(next.uid);
    assert.equal(io.lastRoomState().mixPlan, null);
    await arm();
    await ctl.handleUpdateMixSettings(io, dj, { roomId, settings: { mode: 'off', mixEnabled: false } });
    assert.equal(io.lastRoomState().mixPlan, null);
});

test('a plan with a ramp is refused once the track is ramping; one that is overdue is dropped', async () => {
    const { roomId, io, dj } = await setupRoom();
    const now = Date.now();
    const tempo = { at: now + 2100, length: 3, rate: 1.05 };
    await ctl.handlePlanMix(io, dj, { roomId, plan: await planFor(roomId, 9000, { tempo }) });
    await wait(200);
    assert.ok(io.lastRoomState().currentVideo.tempo);
    // "Mix now", worked out a moment before
    await ctl.handlePlanMix(io, dj, { roomId, plan: await planFor(roomId, 5000, { id: 'plan-now', now: true, tempo: { ...tempo, at: now + 2000 } }) });
    assert.equal(io.lastRoomState().mixPlan.id, 'plan-1');

    const slow = await setupRoom();
    await ctl.handlePlanMix(slow.io, slow.dj, { roomId: slow.roomId, plan: await planFor(slow.roomId, 200) });
    await wait(50);
    assert.equal(slow.io.lastRoomState().mixPlan, null, 'so that the DJ can plan again');
    assert.equal(slow.io.lastRoomState().transition, null);
});

test('only the DJ arms mixes, and only for what is playing and what comes next', async () => {
    const { roomId, io, dj } = await setupRoom();
    const plan = await planFor(roomId, 60_000);
    const before = io.emitted.length;
    await ctl.handlePlanMix(io, fakeSocket('other'), { roomId, plan });
    for (const wrong of [
        { fromUid: 'nope' }, { toUid: 'nope' }, { startedAt: plan.startedAt - 1 }, { startAt: Date.now() - 1 },
        { startAt: Infinity }, { transition: { preset: 'fade' } }, { id: 7 }
    ]) {
        await ctl.handlePlanMix(io, dj, { roomId, plan: { ...plan, ...wrong } });
    }
    assert.equal(io.emitted.length, before);

    await ctl.handlePlanMix(io, dj, { roomId, plan });
    assert.equal(io.lastRoomState().mixPlan.id, 'plan-1');
    await ctl.handlePlanMix(io, dj, { roomId, plan: null });
    assert.equal(io.lastRoomState().mixPlan, null);
});

test('jumping, pausing or another track coming next voids the armed mix', async () => {
    const { roomId, io, dj } = await setupRoom();
    await ctl.handlePlanMix(io, dj, { roomId, plan: await planFor(roomId, 60_000) });
    await ctl.handleMoveInQueue(io, dj, { roomId, uid: (await rs.getRoom(roomId)).queue[1].uid, toIndex: 0 });
    assert.equal(io.lastRoomState().mixPlan, null);

    await wait(2); // a new timeline gets a new stamp
    await ctl.handlePlanMix(io, dj, { roomId, plan: await planFor(roomId, 2150) });
    await ctl.handleSeekVideo(io, dj, { roomId, position: 50 });
    assert.equal(io.lastRoomState().mixPlan, null);
    await wait(300);
    assert.equal(io.lastRoomState().transition, null, 'its timer is off too');
});

test('pausing, jumping or skipping just before the blend acts on the track that is still playing', async () => {
    const start = async () => {
        const room = await setupRoom();
        const { currentVideo, queue } = await rs.getRoom(room.roomId);
        await rs.setTransitions(room.roomId, { [queue[0].uid]: { preset: 'fade', automation: AUTOMATION, bars: 4 } });
        await ctl.handlePlanMix(room.io, room.dj, { roomId: room.roomId, plan: await planFor(room.roomId, 1500) });
        await wait(30);
        assert.equal(room.io.lastRoomState().currentVideo.uid, queue[0].uid, 'the mix is on screen');
        return { ...room, from: currentVideo, next: queue[0] };
    };
    const check = (a, room) => {
        assert.equal(room.currentVideo.uid, a.from.uid);
        assert.equal(room.transition, null);
        assert.deepEqual(room.queue.map(q => q.videoId), a.queue);
        assert.equal(room.queue[0].transition.bars, 4, 'the next track keeps its transition');
    };
    const [paused, sought, skipped, old] = await Promise.all([start(), start(), start(), start()]);

    await ctl.handlePauseVideo(paused.io, paused.dj, { roomId: paused.roomId, position: 100, uid: paused.from.uid });
    check(paused, paused.io.lastRoomState());
    assert.equal(paused.io.lastRoomState().currentVideo.position, 100);

    await ctl.handleSeekVideo(sought.io, sought.dj, { roomId: sought.roomId, position: 20, uid: sought.from.uid });
    check(sought, sought.io.lastRoomState());

    await ctl.handlePlayNext(skipped.io, skipped.dj, { roomId: skipped.roomId });
    assert.equal(skipped.io.lastRoomState().currentVideo.uid, skipped.next.uid, 'the next track, not the one after it');
    assert.equal(skipped.io.lastRoomState().queue.length, 1);

    // An app that doesn't say which track it means acts on the one it shows: the incoming one
    await ctl.handlePauseVideo(old.io, old.dj, { roomId: old.roomId, position: 0 });
    assert.equal(old.io.lastRoomState().currentVideo.uid, old.next.uid);
});

test('a track that is due late in the blend starts from its beginning then', async () => {
    const { roomId, io, dj, playing } = await setupRoom();
    const startAt = Date.now() + 1000;
    await ctl.handleStartTransition(io, dj, { roomId, fromVideoId: playing, startAt, transition: resolved({ introSkip: -6 }) });
    const { currentVideo, transition } = io.lastRoomState();
    assert.equal(currentVideo.position, 0);
    assert.equal(currentVideo.startedAt, startAt + 6000);
    assert.equal(transition.startAt, startAt);
    assert.equal(transition.endsAt, startAt + 8000);
});

test('personal lists: a mix taken back returns the song to its owner and the controls to the DJ', () => {
    const rotation = require(path.join(root, 'services/rotation'));
    const room = {
        settings: { personalLists: true, djCount: 2 }, users: ['a', 'b'], djSeats: ['a', 'b'], djId: 'a', turnDj: 'a',
        lists: { a: [{ uid: 'a2', videoId: 'x', title: 'X' }], b: [{ uid: 'b1', videoId: 'y', title: 'Y' }, { uid: 'b2', videoId: 'z', title: 'Z' }] },
        queue: [], currentVideo: { uid: 'a1' }, stealCooldown: { c: 2 }
    };
    rotation.refreshOnDeck(room);
    room.queue[0].analysis = { bpm: 120 };
    const before = structuredClone({ ...room });

    const undo = rotation.beforeTrackStart(room);
    const item = room.queue.shift();
    rotation.onTrackStart(room, item);
    assert.equal(room.djId, 'b');
    rotation.undoTrackStart(room, item, undo);
    for (const field of ['djId', 'turnDj', 'lists', 'queue', 'stealCooldown']) assert.deepEqual(room[field], before[field], field);
});
