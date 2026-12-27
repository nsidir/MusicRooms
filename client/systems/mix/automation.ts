/**
 * Transition automation: what each deck's volume, EQ and filter do across a blend.
 *
 * Every parameter is a lane of piecewise-linear points [x, y]:
 *   x — progress through the blend, 0 (start) .. 1 (end)
 *   y — 0..1, meaning depends on the parameter:
 *       volume: gain (0 silent, 1 full)
 *       eq:     band level (1 flat, 0 killed)
 *       filter: openness (1 fully open = no filtering, 0 fully closed)
 * Each lane has an `out` (outgoing track) and an `in` (incoming track) curve.
 * The outgoing curve starts at 1 and the incoming one ends at 1 (see pinEnds):
 * outside the blend a track plays as it is, so any other value would be a jump.
 *
 * Named shapes (the options in the editor's Volume / EQ / Filter pages) are
 * just point generators; "Customize" edits the points directly. The top-level
 * presets (Auto, Fade, Rise, …) pick a shape for each page.
 */

export type Point = [number, number];
export interface Lane { out: Point[]; in: Point[] }

export type VolumeShape =
    | 'smooth_crossfade' | 'overlap' | 'fade_in_fade_out' | 'cut_in_fade_out'
    | 'fade_in_cut_out' | 'center_cut' | 'end_cut' | 'custom';
export type EqShape =
    | 'none' | 'center_bass_swap' | 'end_bass_swap' | 'start_bass_swap'
    | 'three_band_fade' | 'quick_bass_cut' | 'long_bass_cut' | 'custom';
export type FilterShape =
    | 'none' | 'lpf_in' | 'lpf_out' | 'lpf_in_lpf_out' | 'lpf_in_hpf_out'
    | 'hpf_in' | 'hpf_out' | 'hpf_in_hpf_out' | 'hpf_in_lpf_out' | 'custom';
export type EffectShape = 'none' | 'echo_out' | 'reverb_out' | 'brake';
export type FilterType = 'lowpass' | 'highpass';
export type MixPreset =
    | 'auto' | 'fade' | 'rise' | 'blend' | 'bass' | 'sweep' | 'cut'
    | 'echo' | 'wash' | 'brake' | 'drop' | 'custom';

/** An effect on the outgoing track, building up until that track is gone. */
export interface Effect {
    shape: EffectShape;
    /** Progress through the blend at which it sets in (default DEFAULT_EFFECT_START). */
    start?: number;
    /** Echo spacing in beats of the outgoing track (default 1). */
    beats?: number;
}
export const DEFAULT_EFFECT_START = 0.75;

export interface Automation {
    volume: { shape: VolumeShape; lane: Lane };
    eq: { shape: EqShape; low: Lane; mid: Lane; high: Lane };
    filter: { shape: FilterShape; outType: FilterType | null; inType: FilterType | null; lane: Lane };
    effect: Effect;
}

// --- Lane helpers ---

const FLAT: Point[] = [[0, 1], [1, 1]];
const SILENT: Point[] = [[0, 0], [1, 0]];
const UP: Point[] = [[0, 0], [1, 1]];
const DOWN: Point[] = [[0, 1], [1, 0]];

const flatLane = (): Lane => ({ out: FLAT, in: FLAT });

/** Step from `from` to `to`, done at x = `at` (a short ramp leads up to it, so a beat at `at` is heard in full). */
const step = (from: number, to: number, at: number, width = 0.04): Point[] => ramp(from, to, Math.max(0, at - width), at);
/** Width of a volume cut: short enough to be heard as one, whatever the blend's length. */
const CUT_WIDTH = 0.01;

/** Ramp from `from` to `to` between x = a and x = b, holding outside. */
const ramp = (from: number, to: number, a: number, b: number): Point[] => {
    const pts: Point[] = [[0, from]];
    if (a > 0) pts.push([a, from]);
    pts.push([b, to]);
    if (b < 1) pts.push([1, to]);
    return pts;
};

/** Equal-power curve sampled as points (sin² + cos² = 1 → constant loudness). */
const equalPower = (rising: boolean, samples = 9): Point[] =>
    Array.from({ length: samples }, (_, i) => {
        const x = i / (samples - 1);
        const y = Math.sin((rising ? x : 1 - x) * Math.PI / 2);
        return [x, Math.round(y * 1000) / 1000] as Point;
    });

/** Value of a lane curve at x (piecewise linear, clamped at the ends). */
export const sampleCurve = (points: Point[], x: number): number => {
    if (!points.length) return 1;
    if (x <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i++) {
        const [x1, y1] = points[i];
        if (x <= x1) {
            const [x0, y0] = points[i - 1];
            return x1 === x0 ? y1 : y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
        }
    }
    return points[points.length - 1][1];
};

/** First x at which a curve reaches the bottom, 1 if it never does: where the outgoing track is gone. */
export const exitPoint = (points: Point[]): number => points.find(([, y]) => y <= 0)?.[0] ?? 1;

/** Rises steeper than this (in x) are cuts: heard as happening at their end. */
const CUT_RISE = 0.05;

/**
 * Progress at which the incoming track is first heard: where its volume leaves
 * the bottom, or where a cut lands.
 */
export const entryPoint = (points: Point[]): number => {
    const i = points.findIndex(([, y]) => y > 0);
    if (i <= 0) return 0;
    const [from, to] = [points[i - 1][0], points[i][0]];
    return to - from <= CUT_RISE ? to : from;
};

const pinnedLane = (lane: Lane): Lane => {
    const [first, last] = [lane.out[0], lane.in[lane.in.length - 1]];
    const out: Point[] = first?.[0] === 0 ? [[0, 1], ...lane.out.slice(1)] : [[0, 1], ...lane.out];
    const into: Point[] = last?.[0] === 1 ? [...lane.in.slice(0, -1), [1, 1]] : [...lane.in, [1, 1]];
    return first?.[0] === 0 && first[1] === 1 && last?.[0] === 1 && last[1] === 1 ? lane : { out, in: into };
};

/** The automation with every outgoing curve starting, and every incoming one ending, at 1 (see the top). */
export const pinEnds = (a: Automation): Automation => ({
    ...a,
    volume: { ...a.volume, lane: pinnedLane(a.volume.lane) },
    eq: { ...a.eq, low: pinnedLane(a.eq.low), mid: pinnedLane(a.eq.mid), high: pinnedLane(a.eq.high) },
    filter: { ...a.filter, lane: pinnedLane(a.filter.lane) }
});

// --- Named shapes ---

export const volumeShape = (shape: Exclude<VolumeShape, 'custom'>): Lane => {
    switch (shape) {
        case 'smooth_crossfade': return { out: equalPower(false), in: equalPower(true) };
        case 'overlap': return { out: ramp(1, 0, 0.75, 1), in: ramp(0, 1, 0, 0.25) };
        case 'fade_in_fade_out': return { out: DOWN, in: UP };
        case 'cut_in_fade_out': return { out: DOWN, in: FLAT };
        case 'fade_in_cut_out': return { out: FLAT, in: UP };
        case 'center_cut': return { out: step(1, 0, 0.5, CUT_WIDTH), in: step(0, 1, 0.5, CUT_WIDTH) };
        // The incoming track is due exactly as the blend ends (see entryPoint)
        case 'end_cut': return { out: FLAT, in: step(0, 1, 1, CUT_WIDTH) };
    }
};

export const eqShape = (shape: Exclude<EqShape, 'custom'>): Automation['eq'] => {
    const swapAt = (at: number) => ({ out: step(1, 0, at), in: step(0, 1, at) });
    const base = { mid: flatLane(), high: flatLane() };
    switch (shape) {
        case 'none': return { shape, low: flatLane(), ...base };
        case 'center_bass_swap': return { shape, low: swapAt(0.5), ...base };
        case 'end_bass_swap': return { shape, low: swapAt(0.95), ...base };
        case 'start_bass_swap': return { shape, low: swapAt(0.05), ...base };
        case 'quick_bass_cut': return { shape, low: { out: ramp(1, 0, 0, 0.1), in: FLAT }, ...base };
        case 'long_bass_cut': return { shape, low: { out: DOWN, in: FLAT }, ...base };
        case 'three_band_fade':
            // Highs swap first, then mids, then the bass
            return {
                shape,
                high: { out: ramp(1, 0, 0, 1 / 3), in: ramp(0, 1, 0, 1 / 3) },
                mid: { out: ramp(1, 0, 1 / 3, 2 / 3), in: ramp(0, 1, 1 / 3, 2 / 3) },
                low: { out: ramp(1, 0, 2 / 3, 1), in: ramp(0, 1, 2 / 3, 1) }
            };
    }
};

export const filterShape = (shape: Exclude<FilterShape, 'custom'>): Automation['filter'] => {
    const none = { out: FLAT, in: FLAT };
    switch (shape) {
        case 'none': return { shape, outType: null, inType: null, lane: none };
        case 'lpf_in': return { shape, outType: null, inType: 'lowpass', lane: { out: FLAT, in: UP } };
        case 'lpf_out': return { shape, outType: 'lowpass', inType: null, lane: { out: DOWN, in: FLAT } };
        case 'lpf_in_lpf_out': return { shape, outType: 'lowpass', inType: 'lowpass', lane: { out: DOWN, in: UP } };
        case 'lpf_in_hpf_out':
            return { shape, outType: 'highpass', inType: 'lowpass', lane: { out: ramp(1, 0, 0.5, 1), in: ramp(0, 1, 0, 0.5) } };
        case 'hpf_in': return { shape, outType: null, inType: 'highpass', lane: { out: FLAT, in: UP } };
        case 'hpf_out': return { shape, outType: 'highpass', inType: null, lane: { out: DOWN, in: FLAT } };
        case 'hpf_in_hpf_out': return { shape, outType: 'highpass', inType: 'highpass', lane: { out: DOWN, in: UP } };
        case 'hpf_in_lpf_out': return { shape, outType: 'lowpass', inType: 'highpass', lane: { out: DOWN, in: UP } };
    }
};

export const buildAutomation = (
    volume: Exclude<VolumeShape, 'custom'>,
    eq: Exclude<EqShape, 'custom'>,
    filter: Exclude<FilterShape, 'custom'>,
    effect: EffectShape | Effect = 'none'
): Automation => ({
    volume: { shape: volume, lane: volumeShape(volume) },
    eq: eqShape(eq),
    filter: filterShape(filter),
    effect: typeof effect === 'string' ? { shape: effect } : effect
});

/** The automation behind each top-level preset ('auto' is decided per pair, see resolve.ts). */
export const PRESET_AUTOMATION: Record<Exclude<MixPreset, 'auto' | 'custom'>, () => Automation> = {
    fade: () => buildAutomation('smooth_crossfade', 'none', 'none'),
    rise: () => buildAutomation('fade_in_cut_out', 'none', 'hpf_out'),
    blend: () => buildAutomation('overlap', 'end_bass_swap', 'lpf_in_hpf_out'),
    bass: () => buildAutomation('overlap', 'center_bass_swap', 'none'),
    sweep: () => buildAutomation('overlap', 'none', 'hpf_in_lpf_out'),
    cut: () => buildAutomation('center_cut', 'none', 'none'),
    echo: () => buildAutomation('end_cut', 'none', 'none', { shape: 'echo_out', start: 0.5 }),
    wash: () => buildAutomation('end_cut', 'none', 'none', { shape: 'reverb_out', start: 0.25 }),
    brake: () => buildAutomation('end_cut', 'none', 'none', { shape: 'brake', start: 0.5 }),
    drop: () => buildAutomation('end_cut', 'none', 'hpf_out')
};

/** Lengths (bars) for presets that only work short; the others keep the length that's set. */
export const PRESET_BARS: Partial<Record<MixPreset, number>> = { echo: 2, wash: 2, brake: 1, drop: 4 };

/** Silence for a deck that has no say (e.g. before a blend starts). */
export const silentLane = (): Lane => ({ out: SILENT, in: SILENT });

// --- Labels ---

export const PRESET_LABELS: Record<MixPreset, string> = {
    auto: 'Auto', fade: 'Fade', rise: 'Rise', blend: 'Blend', bass: 'Bass swap', sweep: 'Filter sweep', cut: 'Cut',
    echo: 'Echo out', wash: 'Reverb wash', brake: 'Vinyl stop', drop: 'Build & drop', custom: 'Custom'
};

export const VOLUME_LABELS: Record<VolumeShape, string> = {
    smooth_crossfade: 'Smooth crossfade',
    overlap: 'Overlap',
    fade_in_fade_out: 'Fade in fade out',
    cut_in_fade_out: 'Cut in fade out',
    fade_in_cut_out: 'Fade in cut out',
    center_cut: 'Center cut',
    end_cut: 'Cut at the end',
    custom: 'Custom'
};

export const EQ_LABELS: Record<EqShape, string> = {
    none: 'None',
    center_bass_swap: 'Center bass swap',
    end_bass_swap: 'End bass swap',
    start_bass_swap: 'Start bass swap',
    three_band_fade: '3-band fade',
    quick_bass_cut: 'Quick bass cut',
    long_bass_cut: 'Long bass cut',
    custom: 'Custom'
};

export const FILTER_LABELS: Record<FilterShape, string> = {
    none: 'None',
    lpf_in: 'Low-pass in',
    lpf_out: 'Low-pass out',
    lpf_in_lpf_out: 'Low-pass in & out',
    lpf_in_hpf_out: 'Low-pass in, high-pass out',
    hpf_in: 'High-pass in',
    hpf_out: 'High-pass out',
    hpf_in_hpf_out: 'High-pass in & out',
    hpf_in_lpf_out: 'High-pass in, low-pass out',
    custom: 'Custom'
};

export const EFFECT_LABELS: Record<EffectShape, string> = {
    none: 'None',
    echo_out: 'Echo out',
    reverb_out: 'Reverb wash',
    brake: 'Vinyl stop'
};
