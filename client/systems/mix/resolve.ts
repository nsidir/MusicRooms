import { keysCompatible } from './camelot';
import { Bars, MixSettings, QueueItem, ResolvedTransition, TrackMeta, TransitionSpec } from './types';

export const MAX_TRANSITION_SECONDS = 32;

/** Fallback tempo when a track has no BPM set and a length is given in bars. */
const ASSUMED_BPM = 120;

/** Length of `bars` 4/4 bars at `bpm`, in seconds. */
export const barsToSeconds = (bars: number, bpm: number): number => (bars * 4 * 60) / bpm;

/** Relative tempo difference, or null if either BPM is unknown. */
export const tempoDelta = (a?: number | null, b?: number | null): number | null =>
    a && b ? Math.abs(a - b) / a : null;

/** Turn a stored spec into something playable: length in seconds. */
export const materialize = (spec: TransitionSpec, outgoingBpm?: number | null): ResolvedTransition => {
    let length: number;
    if (spec.bars) {
        length = barsToSeconds(spec.bars, outgoingBpm || ASSUMED_BPM);
    } else {
        length = spec.seconds ?? 6;
    }
    return {
        preset: spec.preset,
        curve: spec.curve,
        length: Math.min(MAX_TRANSITION_SECONDS, Math.max(0, length)),
        outroTrim: spec.outroTrim || 0,
        introSkip: spec.introSkip || 0
    };
};

/**
 * Automix heuristic. We can't analyse YouTube audio, so it works from the
 * BPM / key the DJ tagged (when present):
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
    incoming: QueueItem
): ResolvedTransition | null => {
    if (settings.mixEnabled && incoming.transition) {
        return materialize(incoming.transition, outgoing.bpm);
    }
    switch (settings.mode) {
        case 'off':
            return null;
        case 'gapless':
            return { preset: 'cut', curve: 'linear', length: 0, outroTrim: 0, introSkip: 0 };
        case 'crossfade':
            return {
                preset: 'fade',
                curve: 'equal_power',
                length: settings.crossfadeSeconds,
                outroTrim: 0,
                introSkip: 0
            };
        case 'automix':
            return materialize(autoTransition(outgoing, incoming), outgoing.bpm);
    }
};

/** Whether the next track should be warmed up on the spare deck. */
export const wantsPreload = (settings: MixSettings, next: QueueItem | undefined): boolean =>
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
