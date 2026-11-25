import { keysCompatible } from './camelot';
import { Bars, MixSettings, ResolvedTransition, TrackAnalysis, TrackMeta, TransitionSpec } from './types';

export const MAX_TRANSITION_SECONDS = 32;

/** Fallback tempo when a track has no BPM set and a length is given in bars. */
const ASSUMED_BPM = 120;

/** Length of `bars` 4/4 bars at `bpm`, in seconds. */
export const barsToSeconds = (bars: number, bpm: number): number => (bars * 4 * 60) / bpm;

/** Relative tempo difference, or null if either BPM is unknown. */
export const tempoDelta = (a?: number | null, b?: number | null): number | null =>
    a && b ? Math.abs(a - b) / a : null;

// --- Audio bounds & beat grid (from analysis) ---

/** Where the music starts (silence skipped), seconds. */
export const musicStart = (track: TrackMeta): number => track.analysis?.audioStart ?? 0;

/** Where the music ends: analysed end if known, else the player's duration. */
export const musicEnd = (track: TrackMeta, playerDuration: number): number => {
    const end = track.analysis?.audioEnd;
    return end && end > 0 ? Math.min(end, playerDuration || end) : playerDuration;
};

type Grid = Pick<TrackAnalysis, 'bpm' | 'beatOffset'>;

const gridOf = (track: TrackMeta): { period: number; offset: number } | null => {
    const a: Grid | null | undefined = track.analysis;
    if (!a?.bpm || a.beatOffset == null) return null;
    return { period: 60 / a.bpm, offset: a.beatOffset };
};

/** Snap `t` to the track's beat grid (every `beats` beats). Unchanged without a grid. */
export const snapToGrid = (
    track: TrackMeta,
    t: number,
    { beats = 1, direction = 'nearest' }: { beats?: number; direction?: 'nearest' | 'up' | 'down' } = {}
): number => {
    const grid = gridOf(track);
    if (!grid) return t;
    const step = grid.period * beats;
    const k = (t - grid.offset) / step;
    const n = direction === 'up' ? Math.ceil(k - 1e-6) : direction === 'down' ? Math.floor(k + 1e-6) : Math.round(k);
    return grid.offset + n * step;
};

/** Beat times of a track between `from` and `to` (seconds). */
export const beatTimes = (track: TrackMeta, from: number, to: number): { t: number; downbeat: boolean }[] => {
    const grid = gridOf(track);
    if (!grid) return [];
    const first = Math.ceil((from - grid.offset) / grid.period);
    const out: { t: number; downbeat: boolean }[] = [];
    for (let n = Math.max(0, first); ; n++) {
        const t = grid.offset + n * grid.period;
        if (t > to) break;
        out.push({ t, downbeat: n % 4 === 0 });
    }
    return out;
};

// --- Specs ---

/** Turn a stored spec into something playable: length in seconds, absolute start position. */
export const materialize = (spec: TransitionSpec, outgoing: TrackMeta, incoming: TrackMeta): ResolvedTransition => {
    let length: number;
    if (spec.bars) {
        length = barsToSeconds(spec.bars, outgoing.bpm || ASSUMED_BPM);
    } else {
        length = spec.seconds ?? 6;
    }
    return {
        preset: spec.preset,
        curve: spec.curve,
        length: Math.min(MAX_TRANSITION_SECONDS, Math.max(0, length)),
        outroTrim: spec.outroTrim || 0,
        introSkip: Math.max(0, musicStart(incoming) + (spec.introSkip || 0))
    };
};

/**
 * Automix heuristic, from BPM / key (detected by analysis, or tagged by the DJ):
 *  - tempo within 6% and harmonically compatible → long, smooth 8-bar blend
 *  - tempo or key clash → short 2-bar fade so the clash is barely audible
 *  - unknown → a medium 4-bar equal-power fade
 */
export const autoTransition = (outgoing: TrackMeta, incoming: TrackMeta): TransitionSpec => {
    const delta = tempoDelta(outgoing.bpm, incoming.bpm);
    const harmonic = keysCompatible(outgoing.key, incoming.key);
    const hasBpm = !!outgoing.bpm;

    const sized = (bars: Bars, seconds: number) => (hasBpm ? { bars } : { seconds });

    if ((delta !== null && delta > 0.06) || harmonic === false) {
        return { preset: 'fade', curve: 'equal_power', ...sized(2, 4), outroTrim: 0, introSkip: 0, auto: true };
    }
    if (delta !== null && harmonic === true) {
        return { preset: 'fade', curve: 's_curve', ...sized(8, 12), outroTrim: 0, introSkip: 0, auto: true };
    }
    return { preset: 'fade', curve: 'equal_power', ...sized(4, 8), outroTrim: 0, introSkip: 0, auto: true };
};

/**
 * The transition that will play between `outgoing` and the next queued track,
 * or null for a plain "play next when it ends".
 */
export const resolveTransition = (
    settings: MixSettings,
    outgoing: TrackMeta,
    incoming: TrackMeta & { transition?: TransitionSpec }
): ResolvedTransition | null => {
    if (settings.mixEnabled && incoming.transition) {
        return materialize(incoming.transition, outgoing, incoming);
    }
    const start = musicStart(incoming);
    switch (settings.mode) {
        case 'off':
            return null;
        case 'gapless':
            // Straight from the last audible moment into the first one
            return { preset: 'cut', curve: 'linear', length: 0, outroTrim: 0, introSkip: start };
        case 'crossfade':
            return {
                preset: 'fade',
                curve: 'equal_power',
                length: settings.crossfadeSeconds,
                outroTrim: 0,
                introSkip: start
            };
        case 'automix': {
            const spec = materialize(autoTransition(outgoing, incoming), outgoing, incoming);
            // Bring the incoming track in on a beat, and mix out on a bar line
            return { ...spec, introSkip: Math.max(0, snapToGrid(incoming, spec.introSkip, { direction: 'up' })), beatSync: true };
        }
    }
};

/** Whether the next track should be warmed up on the spare deck. */
export const wantsPreload = (settings: MixSettings, next: { transition?: TransitionSpec } | undefined): boolean =>
    !!next && (settings.mode !== 'off' || (settings.mixEnabled && !!next.transition));

/** Short human label, e.g. "Fade · 8 bars" or "Cut". */
export const describeSpec = (spec: TransitionSpec): string => {
    const name = PRESET_LABELS[spec.preset];
    if (spec.preset === 'cut' && !spec.bars && !spec.seconds) return name;
    const len = spec.bars ? `${spec.bars} bar${spec.bars === 1 ? '' : 's'}` : `${spec.seconds ?? 0}s`;
    return `${name} · ${len}`;
};

export const describeMode = (settings: MixSettings): string => {
    switch (settings.mode) {
        case 'off': return 'Standard';
        case 'gapless': return 'Gapless';
        case 'crossfade': return `Crossfade ${settings.crossfadeSeconds}s`;
        case 'automix': return 'Automix';
    }
};

export const PRESET_LABELS: Record<TransitionSpec['preset'], string> = {
    fade: 'Fade',
    rise: 'Rise',
    overlap: 'Overlap',
    center_cut: 'Center cut',
    cut: 'Cut'
};

export const CURVE_LABELS: Record<TransitionSpec['curve'], string> = {
    linear: 'Linear',
    equal_power: 'Equal power',
    s_curve: 'S-curve',
    exponential: 'Exponential'
};
