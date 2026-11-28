import { keysCompatible, shiftKey } from './camelot';
import { buildAutomation, PRESET_LABELS } from './automation';
import {
    Bars, MixSettings, ResolvedTempo, ResolvedTransition, TempoMatchSpec, TrackAnalysis, TrackMeta, TransitionSpec
} from './types';
import { MAX_TEMPO_SHIFT, rateSemitones } from '../sync/tempo';

export const MAX_TRANSITION_SECONDS = 32;

/** Fallback tempo when a track has no BPM set and a length is given in bars. */
const ASSUMED_BPM = 120;

/** Length of `bars` 4/4 bars at `bpm`, in seconds. */
export const barsToSeconds = (bars: number, bpm: number): number => (bars * 4 * 60) / bpm;

/** Relative tempo difference, or null if either BPM is unknown. */
export const tempoDelta = (a?: number | null, b?: number | null): number | null =>
    a && b ? Math.abs(a - b) / a : null;

// --- Tempo matching ---

/** Automix only beat-matches up to this tempo change (manual transitions go up to MAX_TEMPO_SHIFT). */
export const AUTO_TEMPO_SHIFT = 0.12;
/** Below this the tempos already match (no ramp). */
const SAME_TEMPO = 0.001;

/**
 * Playback rate that brings the outgoing track to the incoming one's tempo:
 * incoming / outgoing BPM, or half / double that when it's closer (a 70 BPM
 * track mixes into a 140 BPM one at its own tempo). Null when a BPM is unknown
 * or the change would exceed `max`; 1 when they already match.
 */
export const matchRate = (outBpm?: number | null, inBpm?: number | null, max = MAX_TEMPO_SHIFT): number | null => {
    if (!outBpm || !inBpm || outBpm <= 0 || inBpm <= 0) return null;
    const rate = [inBpm, inBpm / 2, inBpm * 2]
        .map(b => b / outBpm)
        .reduce((best, r) => (Math.abs(Math.log(r)) < Math.abs(Math.log(best)) ? r : best));
    if (Math.abs(rate - 1) <= SAME_TEMPO) return 1;
    return Math.abs(rate - 1) <= max + 1e-9 ? rate : null;
};

/** Resolve a tempo match against the two tracks; null when it can't (or needn't) ramp. */
export const resolveTempo = (tempo: TempoMatchSpec | undefined, outgoing: TrackMeta, incoming: TrackMeta): ResolvedTempo | null => {
    if (!tempo || !outgoing.bpm) return null;
    const rate = matchRate(outgoing.bpm, incoming.bpm);
    if (rate === null || rate === 1) return null;
    return {
        rate,
        ramp: barsToSeconds(tempo.rampBars, outgoing.bpm),
        hold: barsToSeconds(tempo.holdBars ?? 0, outgoing.bpm)
    };
};

/** The outgoing track's key as heard at `rate` (pitch follows tempo), for harmonic checks. */
export const keyAtRate = (key: string | null | undefined, rate: number): string | null =>
    shiftKey(key, rateSemitones(rate));

/** A ramp long enough to be gentle: ~0.5% per bar at most, within 4–16 bars. */
export const suggestedRampBars = (rate: number): Bars => {
    const shift = Math.abs(rate - 1);
    return shift <= 0.02 ? 4 : shift <= 0.05 ? 8 : 16;
};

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
    const tempo = resolveTempo(spec.tempo, outgoing, incoming);
    let length: number;
    if (spec.bars) {
        // Beat-matched, the blend runs at the incoming tempo (the outgoing track's, sped up)
        length = barsToSeconds(spec.bars, (outgoing.bpm || ASSUMED_BPM) * (tempo?.rate ?? 1));
    } else {
        length = spec.seconds ?? 6;
    }
    const resolved: ResolvedTransition = {
        preset: spec.preset,
        automation: spec.automation,
        length: Math.min(MAX_TRANSITION_SECONDS, Math.max(0, length)),
        outroTrim: spec.outroTrim || 0,
        introSkip: Math.max(0, musicStart(incoming) + (spec.introSkip || 0))
    };
    if (tempo) resolved.tempo = tempo;
    return resolved;
};

/** Where a mix happens on the outgoing track (buffer seconds), at a given tempo. */
export interface MixOutPlan {
    /** The blend starts / ends at these outgoing positions. */
    blendStart: number;
    mixOut: number;
    /** Blend length, real seconds (the outgoing track covers length × rate of its audio). */
    length: number;
    /** Tempo ramp, outgoing positions; null without one. */
    ramp: { start: number; end: number; rate: number } | null;
}

/**
 * Lay out the end of the outgoing track: the blend finishes `outroTrim` before
 * its music ends, starts on a bar line with `beatSync`, and a tempo ramp (if
 * `rate` ≠ 1) finishes `hold` before it. While the outgoing track plays at
 * `rate`, a blend of `length` s covers `length × rate` of its audio.
 */
export const planMixOut = (
    track: TrackMeta,
    duration: number,
    spec: Pick<ResolvedTransition, 'length' | 'outroTrim' | 'beatSync' | 'tempo'>,
    rate: number
): MixOutPlan => {
    const end = musicEnd(track, duration);
    let mixOut = Math.min(duration, Math.max(1, end - spec.outroTrim));
    const length = Math.min(spec.length, Math.max(0, (mixOut - 1) / rate));
    let blendStart = mixOut - length * rate;
    if (spec.beatSync) {
        // Start the blend on a bar line of the outgoing track
        const start = snapToGrid(track, blendStart, { beats: 4, direction: 'down' });
        if (start > 1 && start < mixOut) {
            blendStart = start;
            mixOut = Math.min(duration, start + length * rate);
        }
    }
    let ramp: MixOutPlan['ramp'] = null;
    if (spec.tempo && rate !== 1) {
        const rampEnd = Math.max(0, blendStart - spec.tempo.hold);
        ramp = { start: Math.max(0, rampEnd - spec.tempo.ramp), end: rampEnd, rate };
    }
    return { blendStart, mixOut, length, ramp };
};

export { rampDuration } from '../sync/tempo';

/**
 * The "Auto" preset, from BPM / key (detected by analysis, or tagged by the DJ):
 *  - tempo within 6% and harmonically compatible → 8-bar DJ blend: overlap,
 *    bass swap at the end, low-pass in / high-pass out
 *  - tempo or key clash → short 2-bar smooth crossfade so the clash is barely audible
 *  - unknown → 4-bar smooth crossfade with a center bass swap
 */
export const autoTransition = (outgoing: TrackMeta, incoming: TrackMeta): TransitionSpec => {
    const bothBpm = !!(outgoing.bpm && incoming.bpm);
    // Beat-match whenever the tempos are close enough; the ramp shifts the outgoing key with it
    const rate = matchRate(outgoing.bpm, incoming.bpm, AUTO_TEMPO_SHIFT);
    const harmonic = keysCompatible(rate ? keyAtRate(outgoing.key, rate) : outgoing.key, incoming.key);
    const hasBpm = !!outgoing.bpm;

    const sized = (bars: Bars, seconds: number) => (hasBpm ? { bars } : { seconds });
    const base: Pick<TransitionSpec, 'preset' | 'outroTrim' | 'introSkip' | 'auto' | 'tempo'> = {
        preset: 'auto', outroTrim: 0, introSkip: 0, auto: true
    };
    if (rate !== null && rate !== 1) base.tempo = { rampBars: suggestedRampBars(rate) };

    if ((bothBpm && rate === null) || harmonic === false) {
        return { ...base, automation: buildAutomation('smooth_crossfade', 'none', 'none'), ...sized(2, 4) };
    }
    if (rate !== null && harmonic === true) {
        return { ...base, automation: buildAutomation('overlap', 'end_bass_swap', 'lpf_in_hpf_out'), ...sized(8, 15) };
    }
    return { ...base, automation: buildAutomation('smooth_crossfade', 'center_bass_swap', 'none'), ...sized(4, 8) };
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
            return { preset: 'cut', automation: buildAutomation('center_cut', 'none', 'none'), length: 0, outroTrim: 0, introSkip: start };
        case 'crossfade':
            return {
                preset: 'fade',
                automation: buildAutomation('smooth_crossfade', 'none', 'none'),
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
    return `${name} · ${len}${spec.tempo ? ' · Sync' : ''}`;
};

export const describeMode = (settings: MixSettings): string => {
    switch (settings.mode) {
        case 'off': return 'Standard';
        case 'gapless': return 'Gapless';
        case 'crossfade': return `Crossfade ${settings.crossfadeSeconds}s`;
        case 'automix': return 'Automix';
    }
};

