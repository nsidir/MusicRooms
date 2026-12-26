/// <reference types="node" />
/**
 * Unit tests for the pure DJ-mix logic (no React, no network).
 * Run with `npm test` (compiles with tsconfig.test.json, runs node:test).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    buildAutomation, entryPoint, eqShape, exitPoint, filterShape, pinEnds, PRESET_AUTOMATION, sampleCurve, volumeShape, Lane
} from '../systems/mix/automation';
import { ALL_KEYS, keysCompatible, toCamelot } from '../systems/mix/camelot';
import { gainsAt, progressAt } from '../systems/mix/curves';
import {
    adjust, alignCues, autoTransition, beatGap, barsToSeconds, beatTimes, describeLength, describeSpec, firstBeat, forOtherTracks,
    materialize, musicEnd, planMixOut, reshape, resolveTransition, snapToGrid, suggestTransition
} from '../systems/mix/resolve';
import { MixSettings, TrackAnalysis, TrackMeta, TransitionSpec } from '../systems/mix/types';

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

test('every preset leaves the tracks as they are outside the blend', () => {
    for (const [name, preset] of Object.entries(PRESET_AUTOMATION)) {
        const a = preset();
        assert.deepEqual(pinEnds(a), a, name);
        for (const lane of [a.volume.lane, a.eq.low, a.eq.mid, a.eq.high, a.filter.lane]) {
            assert.equal(sampleCurve(lane.out, 0), 1, name);
            assert.equal(sampleCurve(lane.in, 1), 1, name);
        }
    }
});

test('drawn curves are pinned where a blend starts and ends', () => {
    const drawn = buildAutomation('smooth_crossfade', 'none', 'none');
    drawn.volume = { shape: 'custom', lane: { out: [[0, 0.5], [1, 0]], in: [[0, 0], [0.9, 0.4]] } };
    const { lane } = pinEnds(drawn).volume;
    assert.deepEqual(lane, { out: [[0, 1], [1, 0]], in: [[0, 0], [0.9, 0.4], [1, 1]] });
});

test('where the incoming track is first heard, and where the outgoing one is gone', () => {
    const at = (shape: Parameters<typeof volumeShape>[0]) => {
        const lane = volumeShape(shape);
        return [entryPoint(lane.in), exitPoint(lane.out)];
    };
    assert.deepEqual(at('smooth_crossfade'), [0, 1]);
    assert.deepEqual(at('cut_in_fade_out'), [0, 1]);
    assert.deepEqual(at('center_cut'), [0.5, 0.5]);
    assert.deepEqual(at('end_cut'), [1, 1]);
    assert.equal(entryPoint([[0, 0], [0.3, 0], [1, 1]]), 0.3, 'a fade is heard from its start');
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

test('changing length or shape keeps the moment the next track is first heard', () => {
    const cut = materialize(
        { preset: 'cut', automation: PRESET_AUTOMATION.cut(), seconds: 8, outroTrim: 0, introSkip: 6 }, {}, {});
    const heard = (s: typeof cut) => s.introSkip + entryPoint(s.automation.volume.lane.in) * s.length;
    assert.equal(heard(cut), 10);
    assert.equal(heard(reshape(cut, { length: 4 })), 10);
    assert.equal(heard(reshape(cut, { automation: PRESET_AUTOMATION.fade() })), 10);
    assert.equal(heard(reshape(cut, { length: 2, automation: PRESET_AUTOMATION.drop() })), 10);
});

const near2 = (a: number, b: number) => near(a, b, 2e-3);
const onGrid = (t: number, beats: number, bar: number, period: number) => {
    const n = (t - bar) / (period * beats);
    near(n, Math.round(n), 1e-3);
};

test('aligned cues start the blend on a bar and bring the next track in on its first beat', () => {
    const from = { bpm: 120, analysis: analysis({ audioStart: 1.7, audioEnd: 197.3 }) };           // beats every 0.5 s from 0.25
    const to = { bpm: 125, analysis: analysis({ bpm: 125, beatOffset: 0.1, audioStart: 2 }) };     // beats every 0.48 s from 0.1
    for (const preset of ['blend', 'cut', 'drop'] as const) {
        const spec: TransitionSpec = { preset, automation: PRESET_AUTOMATION[preset](), bars: 4, outroTrim: 0, introSkip: 0, tempo: { rampBars: 4 } };
        const start = forOtherTracks(spec, from, to);
        const cued = { ...start, ...alignCues(start, from, to) };
        const r = materialize(cued, from, to);
        const plan = planMixOut(from, 200, r, r.tempo!.rate);
        onGrid(plan.blendStart, 4, 1.75, 0.5);
        assert.ok(plan.mixOut <= 197.3 + 1e-6);
        // Heard first exactly on the beat its music starts on
        near2(r.introSkip + entryPoint(r.automation.volume.lane.in) * r.length, firstBeat(to));
    }
});

test('a transition set against another track is put back on the beat', () => {
    const to = { videoId: 'next', bpm: 120, analysis: analysis({ beatOffset: 0.2 }) };
    const spec: TransitionSpec = {
        preset: 'fade', automation: PRESET_AUTOMATION.fade(), bars: 4, outroTrim: 3.33, introSkip: 8.33, fromVideoId: 'a'
    };
    const same = resolveTransition(SETTINGS, { videoId: 'a', bpm: 120, analysis: analysis() }, { ...to, transition: spec })!;
    near(same.introSkip, 8.33);
    assert.equal(same.beatSync, undefined, 'exactly as it was set');
    const other = resolveTransition(SETTINGS, { videoId: 'b', bpm: 120, analysis: analysis() }, { ...to, transition: spec })!;
    assert.equal(other.beatSync, true);
    onGrid(other.introSkip, 1, 0.2, 0.5);
});

test('the suggested transition sounds exactly like Automix, and changing its length keeps the next track in place', () => {
    const from = { bpm: 126, key: '8A', analysis: analysis({ bpm: 126, beatOffset: 0.21, audioEnd: 195.3 }) };
    const to = { bpm: 128, key: '9A', analysis: analysis({ bpm: 128, beatOffset: 0.33, audioStart: 1.1 }) };
    const suggested = suggestTransition(from, to);
    assert.equal(suggested.auto, undefined);
    const set = materialize(suggested, from, to);
    const auto = resolveTransition(SETTINGS, from, { ...to, transition: autoTransition(from, to) })!;
    near(set.introSkip, auto.introSkip);
    near(planMixOut(from, 200, set, set.tempo!.rate).blendStart, planMixOut(from, 200, auto, auto.tempo!.rate).blendStart);
    assert.deepEqual(set.automation, auto.automation);

    const cut = adjust(suggested, { automation: PRESET_AUTOMATION.cut(), bars: 2 }, from, to);
    const r = materialize(cut, from, to);
    near(r.introSkip + r.length / 2, set.introSkip);
});

test('how far apart the beats are: nothing when aligned, what was nudged afterwards', () => {
    const from = { bpm: 126, analysis: analysis({ bpm: 126, beatOffset: 0.21, audioEnd: 195.3 }) };
    const to = { bpm: 128, analysis: analysis({ bpm: 128, beatOffset: 0.33, audioStart: 1.1 }) };
    const gap = (spec: TransitionSpec, a: TrackMeta = from, b: TrackMeta = to) => {
        const r = materialize(spec, a, b);
        return beatGap(r, a, b, planMixOut(a, 200, r, r.tempo?.rate ?? 1).blendStart);
    };
    const aligned = suggestTransition(from, to);
    near(gap(aligned)!, 0, 1e-3);
    near(gap({ ...aligned, introSkip: aligned.introSkip + 0.03 })!, -0.03, 1e-3); // further into the track: its beats come earlier
    near(gap({ ...aligned, outroTrim: aligned.outroTrim + 0.05 })!, -0.05 / materialize(aligned, from, to).tempo!.rate, 1e-3);
    assert.equal(gap({ ...aligned, tempo: undefined }), null, 'different tempos drift apart anyway');
    // Double time counts as the same tempo
    const half = { bpm: 64, analysis: analysis({ bpm: 64, beatOffset: 0.4 }) };
    near(gap(suggestTransition(half, to), half)!, 0, 1e-3);
});

test('"Auto-mix queue" transitions are worked out from what is known when they play', () => {
    // Generated before either track was analysed
    const transition = autoTransition({}, {});
    const from = { bpm: 128, key: '8A', analysis: analysis({ bpm: 128 }) };
    const to = { bpm: 126, key: '9A', analysis: analysis({ bpm: 126 }), transition };
    const r = resolveTransition(SETTINGS, from, to)!;
    assert.equal(r.automation.eq.shape, 'end_bass_swap');
    assert.ok(r.tempo);
    assert.equal(r.beatSync, true);
});

test('one transition for every track: same sound, from each end into each start', () => {
    const spec: TransitionSpec = { preset: 'cut', automation: PRESET_AUTOMATION.cut(), seconds: 6, outroTrim: 20, introSkip: 41, fromVideoId: 'a' };
    const general = forOtherTracks(spec, {}, {});
    assert.equal(general.outroTrim, 0);
    assert.equal(general.introSkip, -3, 'the cut lands on the start of the music');
    assert.equal(general.automation, spec.automation);
});

test('bars are counted from where the music starts, not from the silence before it', () => {
    const track = { analysis: analysis({ audioStart: 1.7 }) }; // beats at 0.25, 0.75, 1.25, 1.75 …
    assert.equal(firstBeat(track), 1.75);
    assert.equal(snapToGrid(track, 9, { beats: 4 }), 9.75);
    assert.deepEqual(beatTimes(track, 0, 4).filter(b => b.downbeat).map(b => b.t), [1.75, 3.75]);
    // The music may be detected just after the beat it starts on
    assert.equal(firstBeat({ analysis: analysis({ audioStart: 0.3 }) }), 0.25);
});

test('lengths go down to a beat and up to 16 slow bars', () => {
    assert.equal(describeLength({ bars: 0.75 }), '3 beats');
    assert.equal(describeLength({ bars: 2.25 }), '2 bars 1 beat');
    assert.equal(describeLength({ bars: 8 }), '8 bars');
    assert.equal(describeLength({ seconds: 2.5 }), '2.5s');
    const spec = { preset: 'fade' as const, automation: PRESET_AUTOMATION.fade(), outroTrim: 0, introSkip: 0 };
    near(materialize({ ...spec, bars: 0.25 }, { bpm: 120 }, {}).length, 0.5);
    near(materialize({ ...spec, bars: 16 }, { bpm: 80 }, {}).length, 48);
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
