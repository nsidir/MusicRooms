/// <reference types="node" />
/**
 * Beat-matching: tempo ramp math, tempo matching between tracks, mix-out
 * planning, and the preview timeline with a ramp.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    rampAdvance, rampDuration, rampExcess, rampRate, rampTimeToAdvance, rateSemitones, timeAtPosition, timelinePosition, timelineRate
} from '../systems/sync/tempo';
import { planRate, startPoint, makeTimeBase } from '../systems/audio/schedule';
import { previewPreroll, previewTimeline } from '../systems/audio/previewTimeline';
import { keyAtRate, matchRate, materialize, planMixOut, resolveTempo, autoTransition, describeSpec } from '../systems/mix/resolve';
import { shiftKey } from '../systems/mix/camelot';
import { PRESET_AUTOMATION } from '../systems/mix/automation';

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

/** Numeric ∫ rate dt, to check the closed forms. */
const integrate = (ramp: { at: number; length: number; rate: number }, t0: number, t1: number, n = 200_000) => {
    let sum = 0;
    const dt = (t1 - t0) / n;
    for (let i = 0; i < n; i++) sum += rampRate(ramp, t0 + (i + 0.5) * dt) * dt;
    return sum;
};

test('ramp advance matches integrating the rate', () => {
    const ramp = { at: 10, length: 20, rate: 100 / 90 };
    for (const [a, b] of [[0, 5], [0, 15], [12, 25], [5, 60], [35, 40]]) {
        near(rampAdvance(ramp, a, b), integrate(ramp, a, b), 1e-5);
    }
    // Slowing down works too
    const down = { at: 0, length: 8, rate: 0.9 };
    near(rampAdvance(down, -2, 12), integrate(down, -2, 12), 1e-5);
    // An instant change is a step
    near(rampExcess({ at: 0, length: 0, rate: 1.1 }, 10), 1);
});

test('ramp rate: 1 before, linear through, held after', () => {
    const ramp = { at: 10, length: 20, rate: 1.1 };
    assert.equal(rampRate(ramp, 5), 1);
    near(rampRate(ramp, 20), 1.05);
    assert.equal(rampRate(ramp, 40), 1.1);
    assert.equal(rampRate(null, 40), 1);
});

test('time to cover a distance inverts the advance', () => {
    const ramp = { at: 10, length: 20, rate: 1.11 };
    for (const d of [0, 3, 10.5, 30, 80]) near(rampAdvance(ramp, 2, rampTimeToAdvance(ramp, 2, d)), d, 1e-6);
    near(rampTimeToAdvance(null, 4, 6), 10);
});

test('room timeline: position, rate and time-at-position follow the ramp', () => {
    // 90 → 100 BPM over 20 s, starting 10 s after the stamp
    const state = { position: 60, startedAt: 1_000_000, paused: false, tempo: { at: 1_010_000, length: 20, rate: 100 / 90 } };
    near(timelinePosition(state, 1_010_000), 70);
    // Ramp covers 20 × (1 + r) / 2 of audio
    near(timelinePosition(state, 1_030_000), 70 + 20 * (1 + 100 / 90) / 2);
    near(timelineRate(state, 1_020_000), (1 + 100 / 90) / 2);
    const t = timeAtPosition(state, 120)!;
    near(timelinePosition(state, t), 120, 1e-6);
    // Paused: frozen
    assert.equal(timelinePosition({ ...state, paused: true }, 1_050_000), 60);
    assert.equal(timeAtPosition({ ...state, paused: true }, 120), null);
    // Before a scheduled start: held at the cue
    assert.equal(timelinePosition({ ...state, startedAt: 1_100_000 }, 1_050_000), 60);
});

test('playbackRate automation: hold, ramp, hold — or join part-way', () => {
    assert.deepEqual(planRate({ at: 12, length: 10, rate: 1.1 }, 10), [
        { type: 'set', value: 1, time: 10 }, { type: 'set', value: 1, time: 12 }, { type: 'ramp', value: 1.1, time: 22 }
    ]);
    const mid = planRate({ at: 12, length: 10, rate: 1.1 }, 17);
    near((mid[0] as any).value, 1.05);
    assert.deepEqual(mid[1], { type: 'ramp', value: 1.1, time: 22 });
    assert.deepEqual(planRate({ at: 12, length: 10, rate: 1.1 }, 30), [{ type: 'set', value: 1.1, time: 30 }]);
    assert.deepEqual(planRate(null, 3), [{ type: 'set', value: 1, time: 3 }]);
});

test('late joins on a ramped timeline start at the integrated position', () => {
    const base = makeTimeBase(100, 1_000_000, 0);
    const tempo = { at: 995_000, length: 0, rate: 1.1 };
    // Stamped at 50 s at t = 990 s; 10 s elapsed, 5 of them at 1.1
    const sp = startPoint(50, 990_000, base, 100, tempo);
    assert.equal(sp.when, 100);
    near(sp.offset, 50 + 10 + 0.5);
});

test('match rate: incoming / outgoing, half / double time, range limited', () => {
    near(matchRate(90, 100)!, 100 / 90);
    near(matchRate(100, 90)!, 0.9);
    near(matchRate(70, 142)!, 71 / 70); // half time of 142
    near(matchRate(140, 72)!, 144 / 140); // double time of 72
    assert.equal(matchRate(128, 128.05), 1);
    assert.equal(matchRate(128, 100), null); // 22% apart
    assert.equal(matchRate(90, 100, 0.1), null); // over a tighter limit
    assert.equal(matchRate(null, 100), null);
});

test('pitch follows tempo: semitones and the key heard', () => {
    near(rateSemitones(2), 12);
    near(rateSemitones(100 / 90), 1.824, 1e-3);
    assert.equal(shiftKey('8B', 1), '3B');   // C → Db
    assert.equal(shiftKey('8A', -1), '1A');  // Am → Abm
    assert.equal(shiftKey('Am', 12), '8A');
    assert.equal(keyAtRate('8A', 100 / 90), '10A'); // ≈ +2 semitones
    assert.equal(keyAtRate('8A', 1.01), '8A');
    assert.equal(shiftKey(null, 2), null);
});

test('materialize: a tempo match resolves to buffer seconds and blends at the incoming tempo', () => {
    const spec = {
        preset: 'fade' as const, automation: PRESET_AUTOMATION.fade(), bars: 8 as const, outroTrim: 0, introSkip: 0,
        tempo: { rampBars: 16 as const, holdBars: 2 as const }
    };
    const r = materialize(spec, { bpm: 90 }, { bpm: 100 });
    near(r.tempo!.rate, 100 / 90);
    near(r.tempo!.ramp, (16 * 4 * 60) / 90);
    near(r.tempo!.hold, (2 * 4 * 60) / 90);
    near(r.length, (8 * 4 * 60) / 100); // 8 bars at 100 BPM
    // Unknown or matching tempo: no ramp
    assert.equal(materialize(spec, { bpm: 90 }, {}).tempo, undefined);
    assert.equal(resolveTempo(spec.tempo, { bpm: 120 }, { bpm: 120 }), null);
    assert.equal(describeSpec(spec), 'Fade · 8 bars · Sync');
});

test('Auto beat-matches close tempos and judges the key as heard', () => {
    const near6 = autoTransition({ bpm: 120, key: '8A' }, { bpm: 127, key: '8A' });
    assert.deepEqual(near6.tempo, { rampBars: 16 });
    // +5.8% ≈ +1 semitone: 8A is heard as 3A, which clashes with 8A
    assert.equal(near6.bars, 2);
    const harmonic = autoTransition({ bpm: 120, key: '8A' }, { bpm: 127, key: '3A' });
    assert.equal(harmonic.bars, 8);
    assert.equal(autoTransition({ bpm: 128, key: '8A' }, { bpm: 128, key: '8A' }).tempo, undefined);
    assert.equal(autoTransition({ bpm: 128 }, { bpm: 100 }).tempo, undefined);
});

test('mix-out plan: the blend covers length × rate of audio and the ramp ends before it', () => {
    const spec = { length: 10, outroTrim: 0, tempo: { rate: 1.1, ramp: 20, hold: 4 } };
    const plan = planMixOut({}, 200, spec, 1.1);
    near(plan.mixOut, 200);
    near(plan.blendStart, 189);
    near(plan.length, 10);
    assert.deepEqual(plan.ramp, { start: 165, end: 185, rate: 1.1 });
    // At normal speed (ramp skipped / failed): no ramp, plain layout
    const flat = planMixOut({}, 200, spec, 1);
    near(flat.blendStart, 190);
    assert.equal(flat.ramp, null);
});

test('preview timeline plays the ramp into the blend', () => {
    const tempo = { rate: 1.1, ramp: 21, hold: 2.2 };
    const preroll = previewPreroll(4, tempo);
    near(preroll, rampDuration(21, 1.1) + 2 + 2);
    const t = previewTimeline({ outDuration: 200, inDuration: 180, length: 8, mixStart: 150, inStart: 0, preroll, postroll: 4, tempo }, 1);
    near(t.blendStart, 1 + preroll);
    // The outgoing audio heard before the blend lands exactly on the mix point
    near(t.outOffset + rampAdvance(t.outTempo, t.start, t.blendStart), 150, 1e-6);
    near(t.outTempo!.at + t.outTempo!.length, t.blendStart - 2);
    // Near the start of the track: preroll shrinks so the audio doesn't reach before 0
    const short = previewTimeline({ outDuration: 200, inDuration: 180, length: 8, mixStart: 10, inStart: 0, preroll, postroll: 4, tempo }, 0);
    near(short.outOffset, 0, 1e-6);
    near(rampAdvance(short.outTempo, 0, short.blendStart), 10, 1e-6);
});
