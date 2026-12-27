/// <reference types="node" />
/**
 * Unit tests for the audio engine's pure logic: parameter mapping, lane →
 * AudioParam scheduling, server ↔ context time, echo timing, the buffer LRU,
 * deck planning, and the engine against a fake AudioContext.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAutomation, PRESET_AUTOMATION } from '../systems/mix/automation';
import { RoomVideoState } from '../systems/sync/SyncManager';
import {
    ECHO_DEFAULT_DELAY_S, EQ_MIN_DB, FILTER_MAX_HZ, FILTER_MIN_HZ, HIGHPASS_CLOSED_HZ,
    echoDelay, echoSendGain, effectLane, eqDb, filterCutoffs, highpassHz, lowpassHz, volumeGain
} from '../systems/audio/params';
import {
    applyEvents, automationValueAt, heardPosition, makeTimeBase, outputLatencyOf, ParamEvent, ParamLike, planLane, sampleXs,
    serverToContextTime, startPoint, timelineConstant, voiceEnvelope
} from '../systems/audio/schedule';
import { SteadyClock } from '../systems/audio/steadyClock';
import { loudnessGain, measureLoudness } from '../systems/audio/loudness';
import { AsyncLRU } from '../systems/audio/lru';
import { activeTransition, automationKey, expectedPosition, planDecks } from '../systems/audio/plan';
import { previewTimeline } from '../systems/audio/previewTimeline';
import { RoomAudioEngine, EngineDeps } from '../systems/audio/engine';
import { isDjMixOn, shouldUseEngine } from '../systems/audio/mode';
import { DEFAULT_MIX_SETTINGS, MixSettings, RoomTransition } from '../systems/mix/types';
import { BufferLike, CtxLike, DeckGraph } from '../systems/audio/graph';

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

// --- Fakes ---

type Call = [string, ...number[]];

class FakeParam implements ParamLike {
    calls: Call[] = [];
    constructor(public value = 0) { }
    setValueAtTime(v: number, t: number) { this.calls.push(['set', v, t]); this.value = v; }
    linearRampToValueAtTime(v: number, t: number) { this.calls.push(['ramp', v, t]); this.value = v; }
    cancelScheduledValues(t: number) { this.calls.push(['cancel', t]); }
}

class FakeNode {
    connections: unknown[] = [];
    connect(dest: unknown) { this.connections.push(dest); return dest; }
    disconnect() { this.connections = []; }
}

class FakeSource extends FakeNode {
    buffer: any = null;
    playbackRate = new FakeParam(1);
    started: [number, number] | null = null;
    stopped: number | null = null;
    start(when = 0, offset = 0) { this.started = [when, offset]; }
    stop(when = 0) { this.stopped = when; }
}

class FakeCtx implements CtxLike {
    currentTime = 100;
    state = 'running';
    outputLatency = 0;
    baseLatency = 0;
    destination = new FakeNode();
    sources: FakeSource[] = [];
    createGain() { return Object.assign(new FakeNode(), { gain: new FakeParam(1) }); }
    createBiquadFilter() {
        return Object.assign(new FakeNode(), { type: 'lowpass', frequency: new FakeParam(350), Q: new FakeParam(1), gain: new FakeParam(0) });
    }
    createDelay() { return Object.assign(new FakeNode(), { delayTime: new FakeParam(0) }); }
    createBufferSource() { const s = new FakeSource(); this.sources.push(s); return s; }
}

// --- Parameter mapping ---

test('EQ level maps to dB: flat at 1, -40 dB kill at 0, log in between', () => {
    assert.equal(eqDb(1), 0);
    assert.equal(eqDb(1.5), 0);
    assert.equal(eqDb(0), EQ_MIN_DB);
    assert.equal(eqDb(-1), EQ_MIN_DB);
    near(eqDb(0.5), 20 * Math.log10(0.5));
    assert.equal(eqDb(0.001), EQ_MIN_DB); // -60 dB clamps
});

test('filter cutoffs sweep exponentially between their open and closed ends', () => {
    near(lowpassHz(1), FILTER_MAX_HZ);
    near(lowpassHz(0), FILTER_MIN_HZ);
    near(lowpassHz(0.5), Math.sqrt(FILTER_MIN_HZ * FILTER_MAX_HZ));
    near(highpassHz(1), FILTER_MIN_HZ);
    near(highpassHz(0), HIGHPASS_CLOSED_HZ);
    near(highpassHz(0.5), Math.sqrt(FILTER_MIN_HZ * HIGHPASS_CLOSED_HZ));
    // Out of range is clamped
    near(lowpassHz(2), FILTER_MAX_HZ);
    near(highpassHz(-1), HIGHPASS_CLOSED_HZ);
});

test('a filter with no type stays fully open whatever the lane says', () => {
    assert.deepEqual(filterCutoffs(null, 0), { highpass: FILTER_MIN_HZ, lowpass: FILTER_MAX_HZ });
    const lp = filterCutoffs('lowpass', 0);
    near(lp.lowpass, FILTER_MIN_HZ);
    assert.equal(lp.highpass, FILTER_MIN_HZ);
    const hp = filterCutoffs('highpass', 0);
    near(hp.highpass, HIGHPASS_CLOSED_HZ);
    assert.equal(hp.lowpass, FILTER_MAX_HZ);
});

test('volume gain is the lane value', () => {
    assert.equal(volumeGain(0), 0);
    assert.equal(volumeGain(0.7), 0.7);
    assert.equal(volumeGain(-1), 0);
});

test('echo delay is one beat of the outgoing track, else 0.375 s', () => {
    near(echoDelay(120), 0.5);
    near(echoDelay(128), 60 / 128);
    assert.equal(echoDelay(null), ECHO_DEFAULT_DELAY_S);
    assert.equal(echoDelay(0), ECHO_DEFAULT_DELAY_S);
    assert.equal(echoDelay(NaN), ECHO_DEFAULT_DELAY_S);
    assert.equal(echoDelay(10), 2); // clamped to the delay line
    near(echoDelay(120, 0.5), 0.25);
});

test('an effect builds up from its start until the outgoing track is gone', () => {
    assert.deepEqual(effectLane(0.25, 0.5), [[0, 0], [0.25, 0], [0.5, 1]]);
    // Set to start after the track is gone: still a short build-up
    assert.deepEqual(effectLane(0.9, 0.5), [[0, 0], [0.45, 0], [0.5, 1]]);
    const events = planLane(effectLane(0.75, 1), echoSendGain, 10, 8, 10);
    const at = (t: number) => events.filter(e => e.time <= t + 1e-9).pop()!.value;
    assert.equal(at(10), 0);
    assert.equal(at(15.9), 0);     // x < 0.75
    assert.ok(at(17.5) > 0);       // rising
    near(events[events.length - 1].value, echoSendGain(1));
    near(events[events.length - 1].time, 18);
});

// --- Time ---

test('server time maps to context time, minus output latency', () => {
    near(serverToContextTime(10_500, 10_000, 3, 0), 3.5);
    near(serverToContextTime(9_000, 10_000, 3, 0), 2);
    near(serverToContextTime(10_500, 10_000, 3, 0.04), 3.46);
    const base = makeTimeBase(3, 10_000, 0.02);
    near(base.toCtx(12_000), 4.98);
});

test('output latency prefers outputLatency, then baseLatency', () => {
    assert.equal(outputLatencyOf({ outputLatency: 0.05, baseLatency: 0.01 }), 0.05);
    assert.equal(outputLatencyOf({ outputLatency: 0, baseLatency: 0.01 }), 0.01);
    assert.equal(outputLatencyOf({}), 0);
});

test('start point: future starts at the anchor, late joins skip ahead', () => {
    const base = makeTimeBase(50, 1_000_000, 0);
    // Scheduled 2 s from now at position 30
    assert.deepEqual(startPoint(30, 1_002_000, base, 50.03), { when: 52, offset: 30 });
    // Started 10 s ago at position 30 → starts at min lead, 10.03 s further in
    const late = startPoint(30, 990_000, base, 50.03);
    near(late.when, 50.03);
    near(late.offset, 40.03);
    // Same timeline either way
    near(timelineConstant(late.offset, late.when), timelineConstant(30, 40));
});

test('heard position accounts for output latency', () => {
    near(heardPosition(10, 100, 101, 0), 11);
    near(heardPosition(10, 100, 101, 0.1), 10.9);
    near(heardPosition(10, 100, 99, 0), 10);
});

// --- Lane scheduling ---

test('sample grid covers the blend every step and includes breakpoints', () => {
    const xs = sampleXs([[0, 1], [0.33, 1], [1, 0]], 1, 0.25);
    assert.deepEqual(xs, [0, 0.25, 0.33, 0.5, 0.75, 1]);
});

test('planLane: holds before the blend, ramps through it', () => {
    const events = planLane([[0, 1], [1, 0]], y => y, 12, 2, 10, 0.5);
    assert.deepEqual(events[0], { type: 'set', value: 1, time: 10 });
    assert.deepEqual(events[1], { type: 'set', value: 1, time: 12 });
    const ramps = events.filter(e => e.type === 'ramp');
    assert.deepEqual(ramps.map(e => e.time), [12.5, 13, 13.5, 14]);
    near(ramps[1].value, 0.5);
    near(ramps[3].value, 0);
});

test('planLane: joining mid-blend starts from the current value', () => {
    const events = planLane([[0, 0], [1, 1]], y => y, 10, 4, 11, 1);
    assert.deepEqual(events[0], { type: 'set', value: 0.25, time: 11 });
    assert.ok(events.slice(1).every(e => e.type === 'ramp' && e.time > 11));
    assert.equal(events[events.length - 1].value, 1);
});

test('planLane: after the blend or with zero length, jump to the end value', () => {
    assert.deepEqual(planLane([[0, 0], [1, 1]], y => y, 10, 4, 20), [{ type: 'set', value: 1, time: 20 }]);
    assert.deepEqual(planLane([[0, 0], [1, 1]], y => y, 12, 0, 10), [
        { type: 'set', value: 0, time: 10 },
        { type: 'set', value: 1, time: 12 }
    ]);
});

test('planLane maps values through nonlinear curves (EQ dB)', () => {
    const events = planLane([[0, 1], [1, 0]], eqDb, 0, 1, 0, 0.5);
    assert.equal(events[0].value, 0);
    near(events.find(e => e.time === 0.5)!.value, 20 * Math.log10(0.5));
    assert.equal(events[events.length - 1].value, EQ_MIN_DB);
});

test('applyEvents cancels, pins the current value, then schedules', () => {
    const p = new FakeParam(0.8);
    const events: ParamEvent[] = [{ type: 'ramp', value: 0, time: 5.01 }];
    applyEvents(p, events, 5);
    assert.deepEqual(p.calls, [['cancel', 5], ['set', 0.8, 5], ['ramp', 0, 5.01]]);

    const q = new FakeParam(0.3);
    applyEvents(q, [{ type: 'set', value: 1, time: 5 }], 5);
    assert.deepEqual(q.calls, [['cancel', 5], ['set', 1, 5]]);
});

test('automationValueAt follows sets and linear ramps', () => {
    const from = { value: 0, time: 0 };
    const events: ParamEvent[] = [{ type: 'ramp', value: 1, time: 2 }, { type: 'set', value: 0.2, time: 3 }];
    assert.equal(automationValueAt(from, events, 1), 0.5);
    assert.equal(automationValueAt(from, events, 2.5), 1);
    assert.equal(automationValueAt(from, events, 3), 0.2);
    assert.equal(automationValueAt(from, [], 9), 0);
});

test('rescheduling mid-ramp pins the real current value, not the ramp target (no volume jump)', () => {
    // FakeParam reports the last scheduled target as .value, like Firefox does
    const p = new FakeParam(0);
    applyEvents(p, [{ type: 'set', value: 0, time: 10 }, { type: 'ramp', value: 1, time: 14 }], 10);
    assert.equal(p.value, 1, 'the browser would now claim full volume');

    // Halfway through the fade-in something re-plans the gain (seek, new lane…)
    p.calls = [];
    applyEvents(p, [{ type: 'ramp', value: 1, time: 14 }], 12);
    assert.deepEqual(p.calls[1], ['set', 0.5, 12], 'held at 0.5, where the fade actually is');

    // And mid fade-out: held where the fade is, not snapped back to 1
    const q = new FakeParam(1);
    applyEvents(q, [{ type: 'ramp', value: 0, time: 4 }], 0);
    q.calls = [];
    applyEvents(q, [{ type: 'ramp', value: 0, time: 5 }], 1);
    assert.deepEqual(q.calls[1], ['set', 0.75, 1]);
});

test('voice envelope: fade-in for joins, exact silence at the stop time', () => {
    assert.deepEqual(voiceEnvelope(10, 0, null, 9), [{ type: 'set', value: 1, time: 9 }]);
    assert.deepEqual(voiceEnvelope(10, 0.15, null, 9, 0.01), [
        { type: 'set', value: 0, time: 10 },
        { type: 'ramp', value: 1, time: 10.15 }
    ]);
    // Joining mid-fade just finishes the ramp
    assert.deepEqual(voiceEnvelope(10, 0.15, null, 10.1), [{ type: 'ramp', value: 1, time: 10.15 }]);
    const stop = voiceEnvelope(10, 0, 20, 15, 0.01);
    assert.deepEqual(stop.slice(-2), [{ type: 'set', value: 1, time: 19.99 }, { type: 'ramp', value: 0, time: 20 }]);
});

// --- LRU ---

test('LRU evicts the least recently used entry', async () => {
    const lru = new AsyncLRU<string, number>({ maxEntries: 2 });
    await lru.load('a', async () => 1);
    await lru.load('b', async () => 2);
    lru.get('a'); // a is fresher than b now
    await lru.load('c', async () => 3);
    assert.deepEqual(lru.keys().sort(), ['a', 'c']);
});

test('LRU evicts by size budget but keeps the newest entry', async () => {
    const lru = new AsyncLRU<string, number>({ maxEntries: 10, maxSize: 10, sizeOf: v => v });
    await lru.load('a', async () => 4);
    await lru.load('b', async () => 4);
    await lru.load('c', async () => 4);
    assert.deepEqual(lru.keys(), ['b', 'c']);
    await lru.load('huge', async () => 50);
    assert.deepEqual(lru.keys(), ['huge']);
});

test('LRU de-duplicates in-flight loads', async () => {
    const lru = new AsyncLRU<string, number>({ maxEntries: 2 });
    let calls = 0;
    let release!: (v: number) => void;
    const loader = () => { calls++; return new Promise<number>(r => { release = r; }); };
    const p1 = lru.load('a', loader);
    const p2 = lru.load('a', loader);
    assert.equal(p1, p2);
    assert.ok(lru.isLoading('a'));
    release(7);
    assert.equal(await p1, 7);
    assert.equal(calls, 1);
    assert.equal(await lru.load('a', loader), 7);
    assert.equal(calls, 1);
});

test('LRU remembers failures for a while', async () => {
    let t = 0;
    const lru = new AsyncLRU<string, number>({ maxEntries: 2, failureTtlMs: 1000, now: () => t });
    let calls = 0;
    const failing = async () => { calls++; throw new Error('nope'); };
    await assert.rejects(lru.load('a', failing));
    await assert.rejects(lru.load('a', failing));
    assert.equal(calls, 1);
    t = 1500;
    await assert.rejects(lru.load('a', failing));
    assert.equal(calls, 2);
    // Per-error TTL override
    const custom = async () => { calls++; throw Object.assign(new Error('x'), { failureTtlMs: 0 }); };
    await assert.rejects(lru.load('b', custom));
    await assert.rejects(lru.load('b', custom));
    assert.equal(calls, 4);
});

// --- Deck planning ---

const video = (over: Partial<RoomVideoState> = {}): RoomVideoState => ({
    videoId: 'cur', uid: 'u-cur', position: 30, startedAt: 1_000_000, paused: false, deck: 1, ...over
});

const transitionInto = (cur: RoomVideoState, over: Partial<RoomTransition> = {}): RoomTransition => ({
    from: { videoId: 'prev', uid: 'u-prev', position: 100, startedAt: 900_000, paused: false, deck: 0, bpm: 120 },
    toUid: cur.uid!,
    startAt: cur.startedAt,
    endsAt: cur.startedAt + 8000,
    spec: {
        preset: 'blend', automation: buildAutomation('overlap', 'end_bass_swap', 'lpf_in_hpf_out', 'echo_out'),
        length: 8, outroTrim: 0, introSkip: 30
    },
    ...over
});

test('planDecks: the current track goes on its deck, nothing on the other', () => {
    const [a, b] = planDecks(video(), null, 1_005_000);
    assert.equal(a, null);
    assert.equal(b?.videoId, 'cur');
    assert.equal(b?.role, 'current');
    assert.equal(b?.blend, null);
});

test('planDecks: during a transition the outgoing deck plays until endsAt', () => {
    const cur = video();
    const t = transitionInto(cur);
    const [out, inn] = planDecks(cur, t, 1_002_000);
    assert.equal(out?.videoId, 'prev');
    assert.equal(out?.role, 'outgoing');
    assert.equal(out?.stopAt, t.endsAt);
    assert.equal(out?.blend?.side, 'out');
    assert.equal(out?.blend?.bpm, 120);
    assert.equal(inn?.blend?.side, 'in');
    // Over once endsAt passes, and ignored when it belongs to another track
    assert.equal(planDecks(cur, t, t.endsAt)[0], null);
    assert.equal(activeTransition(cur, { ...t, toUid: 'other' }, 1_002_000), null);
});

test('expected position follows the room clock and holds before a scheduled start', () => {
    assert.equal(expectedPosition({ position: 30, startedAt: 1000, paused: false }, 3000), 32);
    assert.equal(expectedPosition({ position: 30, startedAt: 5000, paused: false }, 3000), 30);
    assert.equal(expectedPosition({ position: 30, startedAt: 1000, paused: true }, 9000), 30);
});

test('automation key changes with the transition, not with time', () => {
    const cur = video();
    const t = transitionInto(cur);
    const [out, inn] = planDecks(cur, t, 1_001_000);
    assert.notEqual(automationKey(out), automationKey(inn));
    assert.equal(automationKey(planDecks(cur, t, 1_003_000)[1]), automationKey(inn));
    assert.equal(automationKey(planDecks(cur, null, 1_003_000)[1]), 'flat');
});

// --- Preview timeline ---

test('preview timeline: preroll, blend, postroll', () => {
    const t = previewTimeline({ outDuration: 200, inDuration: 180, length: 8, mixStart: 150, inStart: 10, preroll: 4, postroll: 4 }, 1);
    assert.deepEqual(t, {
        start: 1, outOffset: 146, blendStart: 5, length: 8, outStop: 13, inStart: 5, inOffset: 10, end: 17, outTempo: null
    });
    // A track coming in 6 s into the blend starts from its beginning then
    const late = previewTimeline({ outDuration: 200, inDuration: 180, length: 8, mixStart: 150, inStart: -6, preroll: 4, postroll: 4 }, 1);
    assert.deepEqual([late.inStart, late.inOffset, late.end], [11, 0, 17]);
    // Preroll is limited by the start of the track; outgoing stops at its own end
    const s = previewTimeline({ outDuration: 10, inDuration: 180, length: 8, mixStart: 6, inStart: 0, preroll: 4, postroll: 4 }, 0);
    assert.equal(s.outOffset, 2);
    assert.equal(s.outStop, 8);
    const c = previewTimeline({ outDuration: 10, inDuration: 180, length: 8, mixStart: 2, inStart: 0, preroll: 4, postroll: 4 }, 0);
    assert.equal(c.outOffset, 0);
    assert.equal(c.blendStart, 2);
});

// --- Loudness ---

/** Stereo 997 Hz sine (the BS.1770 reference tone): its loudness is its peak level in dBFS. */
const tone = (sampleRate: number, sections: { db: number; seconds: number }[]) => {
    const samples = sections.flatMap(({ db, seconds }) =>
        Array.from({ length: seconds * sampleRate }, (_, n) =>
            Math.pow(10, db / 20) * Math.sin((2 * Math.PI * 997 * n) / sampleRate)));
    const data = Float32Array.from(samples);
    return { sampleRate, length: data.length, numberOfChannels: 2, getChannelData: () => data };
};

test('loudness of the reference tone, at any sample rate', async () => {
    near(await measureLoudness(tone(48_000, [{ db: -8, seconds: 3 }])), -8, 0.1);
    near(await measureLoudness(tone(44_100, [{ db: -23, seconds: 3 }])), -23, 0.1);
});

test('loudness ignores quiet passages, and silence has none', async () => {
    near(await measureLoudness(tone(8_000, [{ db: -10, seconds: 30 }, { db: -40, seconds: 30 }])), -10, 0.2);
    assert.equal(await measureLoudness(tone(8_000, [{ db: -Infinity, seconds: 2 }])), -Infinity);
});

test('loud tracks are turned down to -14 LUFS, quiet ones are never boosted', () => {
    near(loudnessGain(-8), Math.pow(10, -6 / 20));
    assert.equal(loudnessGain(-14), 1);
    assert.equal(loudnessGain(-20), 1);
    assert.equal(loudnessGain(-Infinity), 1);
});

test('a deck plays its track at the level that matches YouTube', () => {
    const ctx = new FakeCtx();
    const deck = new DeckGraph(ctx, new FakeNode());
    const levelOf = (buffer: BufferLike): number => {
        deck.start(buffer, 100, 0, { videoId: 'a', fadeIn: 0 });
        const voice = ctx.sources[ctx.sources.length - 1].connections[0] as any;
        const level = voice.connections[0];
        assert.ok(level.connections.includes(deck.highpass));
        return level.gain.value;
    };
    assert.equal(levelOf({ duration: 200, level: 0.5 }), 0.5);
    assert.equal(levelOf({ duration: 200 }), 1);
    deck.dispose();
});

// --- Engine against a fake context ---

const makeEngine = (opts: { buffers?: Record<string, number>; now?: number; ctx?: FakeCtx } = {}) => {
    const ctx = opts.ctx ?? new FakeCtx();
    const clock = { now: opts.now ?? 1_000_000 };
    const buffers: Record<string, BufferLike> = {};
    for (const [id, duration] of Object.entries(opts.buffers ?? {})) buffers[id] = { duration };
    const ended: string[] = [];
    const deps: EngineDeps = {
        getContext: () => ctx,
        now: () => clock.now,
        peekBuffer: id => buffers[id] ?? null,
        loadBuffer: id => (buffers[id] ? Promise.resolve(buffers[id]) : Promise.reject(new Error('unavailable'))),
        resume: () => { },
        onTrackEnded: (_room, id) => { ended.push(id); }
    };
    const engine = new RoomAudioEngine(deps);
    return { engine, ctx, clock, ended };
};

const input = (currentVideo: RoomVideoState | null, transition: RoomTransition | null = null, isDJ = false) => ({
    roomId: 'r', currentVideo, transition, upcoming: [], isDJ, enabled: true
});

test('engine starts a playing track at the room position (with a fade-in)', () => {
    const { engine, ctx } = makeEngine({ buffers: { cur: 200 } });
    engine.update(input(video({ startedAt: 990_000 })));
    engine.clear();
    assert.equal(ctx.sources.length, 1);
    const [when, offset] = ctx.sources[0].started!;
    near(when, 100.03);
    near(offset, 40.03);
    assert.deepEqual(engine.getSnapshot().active, [false, false]); // cleared
});

test('engine reports which decks it plays; unloaded tracks stay on YouTube', () => {
    const { engine } = makeEngine({ buffers: { cur: 200 } });
    engine.update(input(video()));
    assert.deepEqual(engine.getSnapshot().active, [false, true]);
    engine.update(input(video({ videoId: 'missing' })));
    assert.deepEqual(engine.getSnapshot().active, [false, false]);
    engine.clear();
});

test("the listener's own volume sits between the room master and the speakers", () => {
    const ctx = new FakeCtx();
    const gains: any[] = [];
    const createGain = ctx.createGain.bind(ctx);
    ctx.createGain = () => { const g = createGain(); gains.push(g); return g; };
    const { engine } = makeEngine({ buffers: { cur: 200 }, ctx });
    engine.setListenerVolume(0.4); // before the graph exists: applied when it is built
    engine.update(input(video()));

    const listener = gains.find(g => g.connections.includes(ctx.destination));
    assert.ok(listener, 'a gain feeds the destination');
    assert.equal(listener.gain.value, 0.4);
    assert.ok(gains.some(g => g !== listener && g.connections.includes(listener)), 'the master feeds it');

    engine.setListenerVolume(0);
    assert.equal(listener.gain.value, 0);
    engine.setListenerVolume(3);
    assert.equal(listener.gain.value, 1);
    engine.clear();
});

test('engine stays off when disabled (DJ Mix off / no audio)', () => {
    const { engine, ctx } = makeEngine({ buffers: { cur: 200 } });
    engine.update({ ...input(video()), enabled: false });
    assert.deepEqual(engine.getSnapshot().active, [false, false]);
    assert.equal(ctx.sources.length, 0);
    engine.clear();
});

test('gapless: incoming starts at startAt and outgoing stops at the same instant', () => {
    const { engine, ctx } = makeEngine({ buffers: { prev: 300, cur: 200 } });
    // Previous track playing on deck 0
    const prev: RoomVideoState = { videoId: 'prev', uid: 'u-prev', position: 100, startedAt: 900_000, paused: false, deck: 0 };
    engine.update(input(prev));
    assert.equal(ctx.sources.length, 1);

    // Server schedules a 0-length transition 1.5 s ahead
    const cur = video({ position: 12, startedAt: 1_001_500 });
    const t = transitionInto(cur, {
        from: prev, endsAt: 1_001_500,
        spec: { preset: 'cut', automation: buildAutomation('center_cut', 'none', 'none'), length: 0, outroTrim: 0, introSkip: 12 }
    });
    engine.update(input(cur, t));

    assert.equal(ctx.sources.length, 2, 'the outgoing source keeps playing (no restart)');
    const [outgoing, incoming] = ctx.sources;
    assert.deepEqual(incoming.started, [101.5, 12]);
    assert.ok(outgoing.stopped !== null);
    near(outgoing.stopped!, 101.5 + 0.002); // silent at 101.5, source released right after
    engine.clear();
});

test('mixed transition: outgoing keeps its timeline and stops at endsAt', () => {
    const { engine, ctx } = makeEngine({ buffers: { prev: 300, cur: 200 } });
    const prev: RoomVideoState = { videoId: 'prev', uid: 'u-prev', position: 100, startedAt: 900_000, paused: false, deck: 0 };
    engine.update(input(prev));
    const cur = video({ position: 30, startedAt: 1_002_000 });
    const t = transitionInto(cur, { from: prev });
    engine.update(input(cur, t));
    const [outgoing, incoming] = ctx.sources;
    assert.deepEqual(incoming.started, [102, 30]);
    near(outgoing.stopped!, 110 + 0.002);
    engine.clear();
});

/** Let time pass in ticks, the context clock running `ahead` s ahead of the room by the end of each. */
const pass = (e: ReturnType<typeof makeEngine>, ticks: number, ahead: (i: number) => number, start = e.ctx.currentTime) => {
    const room = e.clock.now;
    for (let i = 1; i <= ticks; i++) {
        e.clock.now = room + i * 250;
        e.ctx.currentTime = start + i * 0.25 + ahead(i);
        e.engine.reconcile();
    }
};

test('real drift > 60 ms triggers one resync; smaller drift does not', () => {
    const e = makeEngine({ buffers: { cur: 200 } });
    e.engine.update(input(video({ startedAt: 1_000_000, position: 30 })));
    assert.equal(e.ctx.sources.length, 1);
    pass(e, 30, () => 0.04);
    assert.equal(e.ctx.sources.length, 1);
    // 100 ms off, and it stays that way → rescheduled at the right offset, once
    pass(e, 30, () => 0.1, 107.5);
    assert.equal(e.ctx.sources.length, 2);
    const [when, offset] = e.ctx.sources[1].started!;
    near(offset - when, 30 - 100.1);
    e.engine.clear();
});

test('a jittery clock reading never restarts a playing track', () => {
    const e = makeEngine({ buffers: { cur: 200 } });
    e.engine.update(input(video()));
    pass(e, 40, i => [0, -0.09, 0.02, -0.05][i % 4]);
    assert.equal(e.ctx.sources.length, 1);
    e.engine.clear();
});

test('a context that was suspended resyncs as soon as it runs again', () => {
    const e = makeEngine({ buffers: { cur: 200 } });
    e.engine.update(input(video({ position: 30, startedAt: 1_000_000 })));
    e.clock.now += 5000; // the context stood still
    e.engine.reconcile();
    assert.equal(e.ctx.sources.length, 2);
    near(e.ctx.sources[1].started![1], 35.03);
    e.engine.clear();
});

test('both decks of a mix are scheduled on one clock, whatever each reading says', () => {
    const e = makeEngine({ buffers: { prev: 300, cur: 200 } });
    const prev: RoomVideoState = { videoId: 'prev', uid: 'u-prev', position: 100, startedAt: 1_000_000, paused: false, deck: 0 };
    e.engine.update(input(prev));
    // The room schedules the next track 10 s after the previous one started; this reading is 40 ms late
    e.clock.now += 8000;
    e.ctx.currentTime += 7.96;
    const cur = video({ position: 30, startedAt: 1_010_000 });
    e.engine.update(input(cur, transitionInto(cur, { from: prev })));
    const [outgoing, incoming] = e.ctx.sources;
    // Where the outgoing track is as the incoming one starts: exactly 10 s in
    near(outgoing.started![1] + incoming.started![0] - outgoing.started![0], 110);
    near(incoming.started![1], 30);
    e.engine.clear();
});

test('steady clock: settles on typical readings before anything plays', () => {
    const steady = new SteadyClock();
    // A context clock that moves in steps of 180 ms; the first reading is the worst one
    const lag = (i: number) => [0.18, 0.05, 0.11, 0.17, 0.01, 0.09][i % 6];
    for (let i = 0; i < 12; i++) steady.read(100 + i * 0.25 - lag(i), 1_000_000 + i * 250, 0, 'idle');
    const { toCtx } = steady.read(103 - lag(1), 1_003_000, 0);
    near(toCtx(1_004_000), 104 - 0.09, 0.021);
    const { epoch } = steady;
    for (let i = 0; i < 100; i++) steady.read(104 + i * 0.25 - lag(i), 1_004_000 + i * 250, 0);
    assert.equal(steady.epoch, epoch, 'and stays there');
});

test('steady clock: follows jumps, holds still during a blend', () => {
    const steady = new SteadyClock();
    steady.read(100, 1_000_000, 0);
    near(steady.read(101, 1_001_000, 0).toCtx(1_002_000), 102);
    for (let i = 0; i < 40; i++) steady.read(102, 1_001_900, 0, 'blending');
    assert.equal(steady.epoch, 1, 'held');
    steady.read(102, 1_001_900, 0);
    assert.equal(steady.epoch, 2, 'moved afterwards');
    near(steady.read(200, 2_000_000, 0).toCtx(2_000_000), 200);
});

// --- Effects and curves on a deck ---

const deckWithBlend = (automation: ReturnType<typeof buildAutomation>, side: 'out' | 'in' = 'out') => {
    const ctx = new FakeCtx();
    const deck = new DeckGraph(ctx, new FakeNode());
    deck.start({ duration: 200 }, 100, 0, { videoId: 'a', fadeIn: 0, tempo: { at: 90, length: 0, rate: 1.1 } });
    deck.applyBlend({ side, startAt: 102_000, length: 8, automation, bpm: 120 }, makeTimeBase(100, 100_000, 0));
    return { ctx, deck, source: ctx.sources[0] };
};
const valueAt = (param: unknown, t: number): number => {
    const calls = (param as FakeParam).calls;
    const from = calls.map(c => c[0]).lastIndexOf('cancel') + 1;
    const events = calls.slice(from).map(([type, value, time]) => ({ type, value, time }) as ParamEvent);
    return automationValueAt({ value: 0, time: 0 }, events, t);
};

test('vinyl stop: the source slows down to a halt as the track goes', () => {
    const { source } = deckWithBlend(PRESET_AUTOMATION.brake());
    near(valueAt(source.playbackRate, 101), 1.1);
    near(valueAt(source.playbackRate, 106), 1.1, 1e-6); // sets in halfway
    near(valueAt(source.playbackRate, 108), 0.55, 1e-6);
    near(valueAt(source.playbackRate, 110), 0, 1e-6);
});

test('vinyl stop: a tempo ramp ahead of it runs its course first', () => {
    const ctx = new FakeCtx();
    const deck = new DeckGraph(ctx, new FakeNode());
    const tempo = { at: 104, length: 6, rate: 1.05 };
    const blend = { side: 'out' as const, startAt: 110_000, length: 4, automation: PRESET_AUTOMATION.brake(), bpm: 126 };
    const check = (rate: unknown) => {
        near(valueAt(rate, 103), 1);
        near(valueAt(rate, 107), 1.025);
        near(valueAt(rate, 111.9), 1.05);
        near(valueAt(rate, 113), 0.525, 1e-6);
        near(valueAt(rate, 114), 0, 1e-6);
    };
    // Laid out before the source starts (preview) …
    deck.applyBlend(blend, makeTimeBase(100, 100_000, 0));
    deck.start({ duration: 200 }, 100, 0, { videoId: 'a', fadeIn: 0, tempo });
    check(ctx.sources[0].playbackRate);
    // … or while it plays (room)
    deck.applyBlend(blend, makeTimeBase(100, 100_000, 0));
    check(ctx.sources[0].playbackRate);
});

test('echo: fed only until the outgoing track is cut, then the tail rings on its own', () => {
    const cut = buildAutomation('center_cut', 'none', 'none', { shape: 'echo_out', start: 0.25, beats: 0.5 });
    const { deck } = deckWithBlend(cut);
    near((deck.echoDelay.delayTime as FakeParam).value, 0.25);
    assert.equal(valueAt(deck.echoSend.gain, 103.9), 0);
    near(valueAt(deck.echoSend.gain, 106), 0.9, 1e-6);
    assert.equal(valueAt(deck.echoSend.gain, 106.03), 0);
    assert.equal(valueAt(deck.echoSend.gain, 109.9), 0);
    // The incoming deck never gets the effect
    assert.equal(valueAt(deckWithBlend(cut, 'in').deck.echoSend.gain, 106), 0);
});

test('pause stops the deck; resume restarts from the paused position', () => {
    const { engine, ctx } = makeEngine({ buffers: { cur: 200 } });
    engine.update(input(video()));
    engine.update(input(video({ paused: true, position: 42 })));
    assert.ok(ctx.sources[0].stopped !== null);
    engine.update(input(video({ paused: false, position: 42, startedAt: 1_000_000 })));
    assert.equal(ctx.sources.length, 2);
    near(ctx.sources[1].started![1], 42.03);
    engine.clear();
});

test('DJ client reports the end of an engine-played track once', () => {
    const { engine, clock, ended } = makeEngine({ buffers: { cur: 60 } });
    const cur = video({ position: 0, startedAt: 1_000_000 });
    engine.update(input(cur, null, true));
    clock.now = 1_000_000 + 61_000;
    (engine as unknown as { tick(): void }).tick();
    (engine as unknown as { tick(): void }).tick();
    assert.deepEqual(ended, ['cur']);
    engine.clear();
});

test('listeners never report track ends', () => {
    const { engine, clock, ended } = makeEngine({ buffers: { cur: 60 } });
    engine.update(input(video({ position: 0 }), null, false));
    clock.now = 1_000_000 + 61_000;
    (engine as unknown as { tick(): void }).tick();
    assert.deepEqual(ended, []);
    engine.clear();
});

test('suspended context asks for a tap', () => {
    const ctx = new FakeCtx();
    ctx.state = 'suspended';
    const { engine } = makeEngine({ buffers: { cur: 200 }, ctx });
    engine.update(input(video()));
    assert.equal(engine.getSnapshot().needsUnlock, true);
    engine.update(input(video({ paused: true })));
    assert.equal(engine.getSnapshot().needsUnlock, false);
    engine.clear();
});

test('handover: switching the engine on mid-track cross-fades in at the room playhead', () => {
    const { engine, ctx } = makeEngine({ buffers: { cur: 200 } });
    const cur = video({ startedAt: 990_000, position: 30 });
    engine.update({ ...input(cur), enabled: false });
    assert.equal(ctx.sources.length, 0);
    assert.deepEqual(engine.getSnapshot().active, [false, false]);

    engine.update({ ...input(cur), enabled: true });
    assert.deepEqual(engine.getSnapshot().active, [false, true]);
    const [when, offset] = ctx.sources[0].started!;
    near(offset, 40.03); // the room's expected playhead at the start time
    // The voice gain ramps 0 → 1 over the 150 ms handover
    const voiceGain = (engine as unknown as { decks: { voice: { gain: { gain: FakeParam } } }[] }).decks[1].voice.gain.gain;
    assert.deepEqual(voiceGain.calls.slice(-2), [['set', 0, when], ['ramp', 1, when + 0.15]]);

    // A later resync is a short click-free fade, not another handover
    ctx.currentTime += 1.2;
    engine.reconcile();
    const resync = ctx.sources[1];
    assert.ok(resync, 'drifted → restarted');
    const g2 = (engine as unknown as { decks: { voice: { gain: { gain: FakeParam } } }[] }).decks[1].voice.gain.gain;
    near(g2.calls[g2.calls.length - 1][2] - resync.started![0], 0.008);
    engine.clear();
});

test('switching the engine off lets the playing track finish and hands over at the next', () => {
    const { engine, ctx } = makeEngine({ buffers: { cur: 200, next: 200 } });
    engine.update(input(video()));
    engine.update({ ...input(video()), enabled: false });
    assert.deepEqual(engine.getSnapshot().active, [false, true]);
    assert.equal(ctx.sources[0].stopped, null);
    engine.update({ ...input(video({ videoId: 'next', uid: 'u-next' })), enabled: false });
    assert.deepEqual(engine.getSnapshot().active, [false, false]);
    near(ctx.sources[0].stopped!, 100 + 0.15 + 0.002);
    engine.clear();
});

test('a custom transition in Standard mode plays through the engine to its end, and on', () => {
    const { engine, ctx, clock } = makeEngine({ buffers: { prev: 300, cur: 200 } });
    const prev: RoomVideoState = { videoId: 'prev', uid: 'u-prev', position: 100, startedAt: 900_000, paused: false, deck: 0 };
    const standard = settings();
    const update = (cur: RoomVideoState, t: RoomTransition | null, queue: { transition?: unknown }[]) =>
        engine.update({ ...input(cur, t), enabled: shouldUseEngine(standard, queue, true, !!t, true) });

    update(prev, null, [{ transition: {} }]);
    // The track leaves the queue, taking the only custom transition with it
    const cur = video({ position: 30, startedAt: 1_002_000 });
    update(cur, transitionInto(cur, { from: prev }), []);
    assert.deepEqual(engine.getSnapshot().active, [true, true]);
    clock.now += 11_000;
    ctx.currentTime += 11;
    update(cur, null, []);
    assert.deepEqual(engine.getSnapshot().active, [false, true]);
    assert.equal(ctx.sources.length, 2, 'nothing restarted');
    engine.clear();
});

// --- Mode ---

const settings = (over: Partial<MixSettings> = {}): MixSettings => ({ ...DEFAULT_MIX_SETTINGS, ...over });

test('DJ Mix is on with a transition mode, or honored custom transitions in the queue', () => {
    assert.equal(isDjMixOn(settings(), []), false);
    assert.equal(isDjMixOn(settings({ mode: 'crossfade' }), []), true);
    assert.equal(isDjMixOn(settings({ mode: 'gapless' }), []), true);
    assert.equal(isDjMixOn(settings({ mode: 'automix' }), []), true);
    assert.equal(isDjMixOn(settings(), [{}, { transition: { preset: 'fade' } }]), true);
    assert.equal(isDjMixOn(settings({ mixEnabled: false }), [{ transition: { preset: 'fade' } }]), false);
    assert.equal(isDjMixOn(settings(), [{}, { transition: undefined }]), false);
});

test('engine only with DJ Mix on, audio available and Web Audio supported', () => {
    const on = settings({ mode: 'crossfade' });
    assert.equal(shouldUseEngine(on, [], true, false, true), true);
    assert.equal(shouldUseEngine(on, [], undefined, false, true), false);
    assert.equal(shouldUseEngine(on, [], false, false, true), false);
    assert.equal(shouldUseEngine(on, [], true, false, false), false);
    assert.equal(shouldUseEngine(settings(), [], true, false, true), false);
    assert.equal(shouldUseEngine(settings(), [], true, true, true), true, 'while a blend is on');
    // Default support check: no Web Audio under node
    assert.equal(shouldUseEngine(on, [], true), false);
});

// --- Tempo ramps (beat-matching) ---

test('a tempo ramp added to a playing track bends the source in place', () => {
    const { engine, ctx } = makeEngine({ buffers: { cur: 200 } });
    engine.update(input(video()));
    assert.equal(ctx.sources.length, 1);
    // Ramp starts 2 s from now, 10 s long, to +10%
    engine.update(input(video({ tempo: { at: 1_002_000, length: 10, rate: 1.1 } })));
    engine.clear();
    assert.equal(ctx.sources.length, 1, 'no restart');
    const calls = ctx.sources[0].playbackRate.calls.filter(c => c[0] !== 'cancel');
    assert.deepEqual(calls.slice(-2), [['set', 1, 102], ['ramp', 1.1, 112]]);
});

test('joining mid-ramp starts at the integrated position, at the current rate', () => {
    const { engine, ctx } = makeEngine({ buffers: { cur: 200 }, now: 1_015_000 });
    // Started at 30 s at t=1000 s; ramp 1 → 1.1 over 10 s from t=1010 s; now t=1015 s
    engine.update(input(video({ tempo: { at: 1_010_000, length: 10, rate: 1.1 } })));
    engine.clear();
    const [when, offset] = ctx.sources[0].started!;
    near(when, 100.03);
    // 15.03 s elapsed + 0.05 × 5.03² / 10 extra
    near(offset, 30 + 15.03 + (0.1 * 5.03 * 5.03) / 20, 1e-6);
    // Halfway through the ramp: start at 1.05, finish it on the room's schedule
    const rate = ctx.sources[0].playbackRate.calls.find(c => c[0] === 'set')!;
    near(rate[1], 1.05, 1e-9);
    const ramp = ctx.sources[0].playbackRate.calls.find(c => c[0] === 'ramp')!;
    assert.deepEqual(ramp, ['ramp', 1.1, 105]);
});

test('a ramped source is not mistaken for drift', () => {
    const { engine, ctx, clock } = makeEngine({ buffers: { cur: 200 } });
    const v = video({ tempo: { at: 1_001_000, length: 4, rate: 1.1 } });
    engine.update(input(v));
    for (let i = 0; i < 10; i++) {
        clock.now += 1000;
        ctx.currentTime += 1;
        engine.reconcile();
    }
    engine.clear();
    assert.equal(ctx.sources.length, 1);
});

test('the track end comes sooner on a sped-up timeline', () => {
    const { engine, ended, clock } = makeEngine({ buffers: { cur: 100 } });
    // From 30 s at rate 1.1 straight away: 70 s of audio take ~63.6 s
    engine.update(input(video({ tempo: { at: 1_000_000, length: 0, rate: 1.1 } }), null, true));
    clock.now = 1_000_000 + 63_000;
    (engine as any).tick();
    const early = [...ended];
    clock.now = 1_000_000 + 63_700;
    (engine as any).tick();
    engine.clear();
    assert.deepEqual(early, []);
    assert.deepEqual(ended, ['cur']);
});

test('echo timing uses the outgoing tempo as sped up for the blend', () => {
    const cur = video({ startedAt: 1_010_000 });
    const t = transitionInto(cur, {
        startAt: 1_010_000,
        from: { videoId: 'prev', uid: 'u-prev', position: 100, startedAt: 900_000, paused: false, deck: 0, bpm: 100,
            tempo: { at: 1_000_000, length: 5, rate: 1.1 } }
    });
    const [outgoing] = planDecks(cur, t, 1_000_000);
    near(outgoing!.blend!.bpm!, 110);
    assert.equal(outgoing!.tempo?.rate, 1.1);
});
