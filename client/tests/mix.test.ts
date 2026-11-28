/// <reference types="node" />
/**
 * Unit tests for the pure DJ-mix logic (no React, no network).
 * Run with `npm test` (compiles with tsconfig.test.json, runs node:test).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    buildAutomation, eqShape, filterShape, PRESET_AUTOMATION, sampleCurve, volumeShape, Lane
} from '../systems/mix/automation';
import { ALL_KEYS, keysCompatible, toCamelot } from '../systems/mix/camelot';
import { gainsAt, progressAt } from '../systems/mix/curves';
import {
    autoTransition, barsToSeconds, beatTimes, describeSpec, materialize, musicEnd, resolveTransition, snapToGrid
} from '../systems/mix/resolve';
import { MixSettings, TrackAnalysis } from '../systems/mix/types';

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);
const ends = (lane: Lane) => ({
    out: [sampleCurve(lane.out, 0), sampleCurve(lane.out, 1)],
    in: [sampleCurve(lane.in, 0), sampleCurve(lane.in, 1)]
});

// --- Camelot ---

test('note names and Camelot codes map onto the wheel', () => {
    assert.equal(toCamelot('Am')?.code, '8A');
    assert.equal(toCamelot('C')?.code, '8B');
    assert.equal(toCamelot('F#m')?.code, '11A');
    assert.equal(toCamelot('Bbm')?.code, '3A');
    assert.equal(toCamelot('Db')?.code, '3B');
    assert.equal(toCamelot('G#')?.code, '4B');
    assert.equal(toCamelot('12b')?.code, '12B');
    assert.equal(toCamelot('H'), null);
    assert.equal(ALL_KEYS.length, 24);
    assert.equal(new Set(ALL_KEYS.map(k => k.name)).size, 24);
});

test('harmonic compatibility follows the wheel', () => {
    assert.equal(keysCompatible('8A', '9A'), true);
    assert.equal(keysCompatible('12A', '1A'), true);
    assert.equal(keysCompatible('8A', '8B'), true);
    assert.equal(keysCompatible('8A', '10A'), false);
    assert.equal(keysCompatible('8A', '9B'), false);
    assert.equal(keysCompatible(null, '9B'), null);
});

// --- Automation lanes ---

test('sampleCurve interpolates and clamps', () => {
    const pts: [number, number][] = [[0, 0], [0.5, 1], [1, 0.5]];
    near(sampleCurve(pts, 0.25), 0.5);
    near(sampleCurve(pts, 0.75), 0.75);
    near(sampleCurve(pts, -1), 0);
    near(sampleCurve(pts, 2), 0.5);
    near(sampleCurve([], 0.3), 1);
});

test('every volume shape hands over from the outgoing to the incoming track', () => {
    for (const shape of ['smooth_crossfade', 'overlap', 'fade_in_fade_out', 'center_cut'] as const) {
        const e = ends(volumeShape(shape));
        assert.deepEqual(e.out, [1, 0], shape);
        assert.deepEqual(e.in, [0, 1], shape);
    }
    assert.deepEqual(ends(volumeShape('cut_in_fade_out')).in, [1, 1]);
    assert.deepEqual(ends(volumeShape('fade_in_cut_out')).out, [1, 1]);
});

test('smooth crossfade keeps constant power', () => {
    const lane = volumeShape('smooth_crossfade');
    for (const x of [0, 0.125, 0.5, 0.875, 1]) {
        near(sampleCurve(lane.out, x) ** 2 + sampleCurve(lane.in, x) ** 2, 1, 0.01);
    }
});

test('bass swaps swap the low band at the right moment', () => {
    const center = eqShape('center_bass_swap').low;
    assert.equal(sampleCurve(center.out, 0.4), 1);
    assert.equal(sampleCurve(center.out, 0.6), 0);
    assert.equal(sampleCurve(center.in, 0.4), 0);
    assert.equal(sampleCurve(center.in, 0.6), 1);
    const end = eqShape('end_bass_swap').low;
    assert.equal(sampleCurve(end.out, 0.9), 1);
    assert.equal(sampleCurve(end.in, 0.9), 0);
    const threeBand = eqShape('three_band_fade');
    assert.equal(sampleCurve(threeBand.high.in, 1 / 3), 1, 'highs first');
    assert.equal(sampleCurve(threeBand.low.in, 2 / 3), 0, 'bass last');
});

test('filter shapes set filter types and open/close the right decks', () => {
    const f = filterShape('lpf_in_hpf_out');
    assert.equal(f.inType, 'lowpass');
    assert.equal(f.outType, 'highpass');
    assert.deepEqual(ends(f.lane).in, [0, 1], 'incoming opens');
    assert.deepEqual(ends(f.lane).out, [1, 0], 'outgoing closes');
    assert.equal(filterShape('none').inType, null);
});

test('presets combine shapes', () => {
    const blend = PRESET_AUTOMATION.blend();
    assert.equal(blend.volume.shape, 'overlap');
    assert.equal(blend.eq.shape, 'end_bass_swap');
    assert.equal(blend.filter.shape, 'lpf_in_hpf_out');
    assert.equal(PRESET_AUTOMATION.rise().filter.shape, 'hpf_out');
});

// --- Gains over time (YouTube fallback) ---

test('gainsAt follows the volume lane against the clock', () => {
    const spec = { preset: 'fade' as const, automation: buildAutomation('fade_in_fade_out', 'none', 'none'), length: 10, outroTrim: 0, introSkip: 0 };
    assert.deepEqual(gainsAt(spec, 1000, 999), { out: 1, in: 0 });
    const mid = gainsAt(spec, 1000, 6000);
    near(mid.out, 0.5);
    near(mid.in, 0.5);
    assert.deepEqual(gainsAt(spec, 1000, 11_001), { out: 0, in: 1 });
    near(progressAt(spec, 1000, 3500), 0.25);
    const gapless = { ...spec, length: 0 };
    assert.deepEqual(gainsAt(gapless, 1000, 999), { out: 1, in: 0 });
    assert.deepEqual(gainsAt(gapless, 1000, 1000), { out: 0, in: 1 });
});

// --- Resolution ---

const SETTINGS: MixSettings = { mode: 'off', crossfadeSeconds: 6, mixEnabled: true };
const analysis = (o: Partial<TrackAnalysis> = {}): TrackAnalysis => ({
    duration: 200, audioStart: 0, audioEnd: 200, bpm: 120, beatOffset: 0.25, key: 'Am', ...o
});

test('modes resolve to the expected transitions', () => {
    assert.equal(resolveTransition(SETTINGS, {}, {}), null);
    const cf = resolveTransition({ ...SETTINGS, mode: 'crossfade' }, {}, {})!;
    assert.equal(cf.length, 6);
    assert.equal(cf.automation.volume.shape, 'smooth_crossfade');
    assert.equal(resolveTransition({ ...SETTINGS, mode: 'gapless' }, {}, {})!.length, 0);
});

test('gapless and crossfade come in where the music starts', () => {
    const incoming = { analysis: analysis({ audioStart: 1.7 }) };
    assert.equal(resolveTransition({ ...SETTINGS, mode: 'gapless' }, {}, incoming)!.introSkip, 1.7);
    assert.equal(resolveTransition({ ...SETTINGS, mode: 'crossfade' }, {}, incoming)!.introSkip, 1.7);
});

test('automix comes in on a beat and mixes out on a bar line', () => {
    const r = resolveTransition({ ...SETTINGS, mode: 'automix' }, { bpm: 120, analysis: analysis() }, { analysis: analysis({ audioStart: 1.7 }) })!;
    assert.equal(r.introSkip, 1.75);
    assert.equal(r.beatSync, true);
});

test('custom transitions override the mode; cue points are relative to the music bounds', () => {
    const transition = { preset: 'rise' as const, automation: PRESET_AUTOMATION.rise(), bars: 8 as const, outroTrim: 2, introSkip: -0.7 };
    const r = resolveTransition(SETTINGS, { bpm: 128 }, { analysis: analysis({ audioStart: 1.7 }), transition })!;
    near(r.length, 15);
    near(r.introSkip, 1);
    assert.equal(r.outroTrim, 2);
    assert.equal(resolveTransition({ ...SETTINGS, mixEnabled: false }, {}, { transition }), null);
});

test('the Auto preset adapts to tempo and key', () => {
    const blend = autoTransition({ bpm: 128, key: '8A' }, { bpm: 126, key: '9A' });
    assert.equal(blend.bars, 8);
    assert.equal(blend.automation.eq.shape, 'end_bass_swap');
    assert.equal(autoTransition({ bpm: 128, key: '8A' }, { bpm: 100, key: '9A' }).bars, 2);
    assert.equal(autoTransition({}, {}).seconds, 8);
    assert.equal(blend.preset, 'auto');
});

test('lengths in bars follow the outgoing tempo', () => {
    near(barsToSeconds(8, 128), 15);
    const spec = { preset: 'fade' as const, automation: PRESET_AUTOMATION.fade(), bars: 4 as const, outroTrim: 0, introSkip: 0 };
    near(materialize(spec, { bpm: 120 }, {}).length, 8);
    near(materialize(spec, {}, {}).length, 8, 1e-6); // assumes 120 BPM without one
    assert.equal(describeSpec(spec), 'Fade · 4 bars');
});

test('beat grid helpers', () => {
    const track = { analysis: analysis() };
    assert.equal(musicEnd({ analysis: analysis({ audioEnd: 191.3 }) }, 200.4), 191.3);
    assert.equal(musicEnd({}, 200.4), 200.4);
    assert.equal(snapToGrid(track, 10.1), 10.25);
    assert.equal(snapToGrid(track, 10.1, { beats: 4, direction: 'down' }), 8.25);
    assert.equal(snapToGrid({}, 10.1), 10.1);
    const beats = beatTimes(track, 0, 2.3);
    assert.deepEqual(beats.map(b => b.t), [0.25, 0.75, 1.25, 1.75, 2.25]);
    assert.equal(beats[0].downbeat, true);
});
