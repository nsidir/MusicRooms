/// <reference types="node" />
/** The mix planner: when the current track mixes into the next one, on the room clock. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRESET_AUTOMATION } from '../systems/mix/automation';
import { currentMix, needsArming, PLAN_LEAD_S, PlanInput, planMix } from '../systems/mix/planMix';
import { ArmedMix, DEFAULT_MIX_SETTINGS, QueueItem, TransitionSpec } from '../systems/mix/types';
import { timelinePosition } from '../systems/sync/tempo';
import { RoomVideoState } from '../systems/sync/SyncManager';

const near = (a: number, b: number, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);
const T0 = 1_000_000_000;

const analysis = (bpm: number, beatOffset = 0) => ({ duration: 200, audioStart: 0, audioEnd: 200, bpm, beatOffset, key: null });
const playing = (o: Partial<RoomVideoState> = {}): RoomVideoState =>
    ({ videoId: 'a', uid: 'ua', position: 0, startedAt: T0, paused: false, deck: 0, bpm: 120, analysis: analysis(120), ...o });
const spec = (o: Partial<TransitionSpec> = {}): TransitionSpec =>
    ({ preset: 'fade', automation: PRESET_AUTOMATION.fade(), seconds: 8, outroTrim: 10, introSkip: 0, ...o });
const next = (transition?: TransitionSpec, bpm = 120): QueueItem =>
    ({ uid: 'ub', videoId: 'b', title: 'B', bpm, analysis: analysis(bpm), transition });

const input = (o: Partial<PlanInput> = {}): PlanInput =>
    ({ current: playing(), next: next(spec()), settings: DEFAULT_MIX_SETTINGS, duration: 200, now: T0 + 30_000, ...o });

test('planned right away, for exactly where the DJ put it', () => {
    const plan = planMix(input())!;
    near(plan.startAt, T0 + 182_000); // 8 s blend ending 10 s before the end
    assert.equal(plan.transition.length, 8);
    assert.equal(plan.tempo, null);
    assert.deepEqual([plan.fromUid, plan.startedAt, plan.toUid], ['ua', T0, 'ub']);
});

test('nothing to plan: no transition, paused, or the track is as good as over', () => {
    assert.equal(planMix(input({ next: next() })), null);
    assert.equal(planMix(input({ current: playing({ paused: true }) })), null);
    assert.equal(planMix(input({ now: T0 + 199_000 })), null);
    assert.equal(planMix(input({ duration: 8 })), null);
});

test('a tempo match ramps ahead of the blend and the blend starts where it should on the ramped track', () => {
    const plan = planMix(input({ next: next(spec({ bars: 4, seconds: undefined, tempo: { rampBars: 8, holdBars: 2 } }), 126) }))!;
    near(plan.tempo!.rate, 1.05);
    const ramped = { ...playing(), tempo: plan.tempo };
    near(plan.transition.length, (4 * 240) / 126);
    // The blend covers 8 s of the outgoing track's audio (4 of its bars) and ends 10 s before its end
    near(timelinePosition(ramped, plan.startAt), 182);
    // The ramp covers 8 bars (16 s) of audio and is over 2 bars (4 s) before the blend
    near(timelinePosition(ramped, plan.tempo!.at), 162);
    near(timelinePosition(ramped, plan.tempo!.at + plan.tempo!.length * 1000), 178);

    // Once the server has applied the ramp, it is still the same mix at the same time
    const after = planMix(input({
        current: ramped, now: plan.tempo!.at,
        next: next(spec({ bars: 4, seconds: undefined, tempo: { rampBars: 8, holdBars: 2 } }), 126)
    }))!;
    assert.equal(after.id, plan.id);
    assert.equal(after.tempo, null);
    near(after.startAt, plan.startAt, 0.01);
});

test('jumping close to the mix squeezes the ramp, and then drops it', () => {
    const matched = next(spec({ bars: 4, seconds: undefined, tempo: { rampBars: 8 } }), 126);
    const late = planMix(input({ next: matched, now: T0 + 175_000 }))!;
    near(late.tempo!.at, T0 + 175_000 + PLAN_LEAD_S * 1000);
    assert.ok(late.tempo!.length < 6);
    const tooLate = planMix(input({ next: matched, now: T0 + 180_500 }))!;
    assert.equal(tooLate.tempo, null);
    near(tooLate.transition.length, (4 * 240) / 126); // still its own length: the end of the track leaves room for it
});

test('jumping into the blend plays what is left of it, on the beat', () => {
    const plan = planMix(input({ now: T0 + 184_100 }))!;
    const start = (plan.startAt - T0) / 1000;
    assert.ok(start >= 185.3 && start < 186, `${start}`);
    near(start * 2, Math.round(start * 2));
    near(start + plan.transition.length, 190);
});

test('jumping past the blend mixes at the end of the track instead of cutting it off', () => {
    const plan = planMix(input({ now: T0 + 191_000 }))!;
    near(plan.startAt, T0 + 192_500, 501);
    near((plan.startAt - T0) / 1000 + plan.transition.length, 200);
});

test('a shortened cut still brings the next track in at the same spot of its music', () => {
    const cut = spec({ preset: 'cut', automation: PRESET_AUTOMATION.cut(), introSkip: 12 }); // heard from 16 s
    const plan = planMix(input({ next: next(cut), now: T0 + 184_100 }))!;
    assert.ok(plan.transition.length < 5);
    near(plan.transition.introSkip + plan.transition.length / 2, 16);
});

test('"Mix now" starts at the next bar line, after a short ramp when the tempo is matched', () => {
    const plan = planMix(input({ immediately: true, now: T0 + 60_100 }))!;
    assert.equal(plan.now, true);
    near(plan.startAt, T0 + 64_000); // 62.1 s → bar line at 64 s
    assert.equal(plan.transition.length, 8);
    const matched = next(spec({ tempo: { rampBars: 16 } }), 126);
    const ramped = planMix(input({ immediately: true, now: T0 + 60_100, next: matched }))!;
    near(ramped.tempo!.at, T0 + 62_100);
    near((timelinePosition({ ...playing(), tempo: ramped.tempo }, ramped.startAt)) % 2, 0);
    assert.ok(ramped.startAt >= ramped.tempo!.at + ramped.tempo!.length * 1000 - 1);
});

test('"Mix now" while the tempo is ramping waits until the beats match', () => {
    const tempo = { at: T0 + 60_000, length: 10, rate: 1.05 };
    const matched = next(spec({ tempo: { rampBars: 16 } }), 126);
    const current = playing({ tempo });
    const plan = planMix(input({ current, immediately: true, now: T0 + 62_000, next: matched }))!;
    assert.equal(plan.tempo, null);
    assert.ok(plan.startAt >= T0 + 70_000 && plan.startAt < T0 + 72_000, `${(plan.startAt - T0) / 1000}`);
    near(timelinePosition(current, plan.startAt) % 2, 0);
});

test('led by a YouTube player: timed from where that player is, without a ramp', () => {
    const matched = next(spec({ tempo: { rampBars: 8 } }), 126);
    const plan = planMix(input({ next: matched, now: T0 + 100_000, playerPosition: 98.5 }))!;
    assert.equal(plan.tempo, null);
    near(plan.startAt, T0 + 100_000 + (182 - 98.5) * 1000);
});

test('waits for the blend that is still running', () => {
    const plan = planMix(input({ duration: 20, now: T0 + 1000, notBefore: T0 + 12_000 }))!;
    assert.ok(plan.startAt >= T0 + 12_000);
});

test('armed again only when the mix changed', () => {
    const plan = planMix(input())!;
    const armed: ArmedMix = { id: plan.id, fromUid: 'ua', startedAt: T0, toUid: 'ub', startAt: Math.round(plan.startAt), tempoAt: null, now: false };
    const now = T0 + 30_000;
    assert.equal(needsArming(plan, null, now), true);
    assert.equal(needsArming(plan, armed, now), false);
    assert.equal(needsArming(planMix(input({ next: next(spec({ seconds: 6 })) }))!, armed, now), true, 'another length');
    // The end of the track turned out to be elsewhere
    const moved = planMix(input({ duration: 190 }))!;
    assert.equal(needsArming(moved, armed, now), true);
    assert.equal(needsArming(moved, armed, armed.startAt - 2000), false, 'too late to move it');

    assert.equal(currentMix(armed, playing(), next()), armed);
    assert.equal(currentMix(armed, playing({ startedAt: T0 + 5 }), next()), null, 'the DJ jumped');
    assert.equal(currentMix(armed, playing(), { ...next(), uid: 'other' }), null, 'another track comes next');
});
