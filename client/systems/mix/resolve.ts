import { keysCompatible, shiftKey } from './camelot';
import { buildAutomation, entryPoint, pinEnds, PRESET_LABELS } from './automation';
import {
    Bars, MixSettings, RampBars, ResolvedTempo, ResolvedTransition, TempoMatchSpec, TrackAnalysis, TrackMeta, TransitionSpec
} from './types';
import { MAX_TEMPO_SHIFT, rateSemitones } from '../sync/tempo';

/** Room for 16 bars down to 60 BPM. */
export const MAX_TRANSITION_SECONDS = 64;

/** Cue points reach this far into a track, and this far from its end (s). */
export const MAX_CUE_SECONDS = 15 * 60;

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
export const suggestedRampBars = (rate: number): RampBars => {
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

/** The track's beat grid; `bar` is the beat bars are counted from: the first one of its music. */
const gridOf = (track: TrackMeta): { period: number; offset: number; bar: number } | null => {
    const a: Grid | null | undefined = track.analysis;
    if (!a?.bpm || a.beatOffset == null) return null;
    const period = 60 / a.bpm;
    // The detected start of the music may lie just after the beat it starts on
    const n = Math.max(0, Math.ceil((musicStart(track) - period / 4 - a.beatOffset) / period));
    return { period, offset: a.beatOffset, bar: a.beatOffset + n * period };
};

/** Seconds per beat of the track's own grid, null without one. */
export const beatPeriod = (track: TrackMeta): number | null => gridOf(track)?.period ?? null;

/** The beat the track's music starts on, or simply where it starts without a grid. */
export const firstBeat = (track: TrackMeta): number => gridOf(track)?.bar ?? musicStart(track);

/** Snap `t` to the track's beat grid (every `beats` beats). Unchanged without a grid. */
export const snapToGrid = (
    track: TrackMeta,
    t: number,
    { beats = 1, direction = 'nearest' }: { beats?: number; direction?: 'nearest' | 'up' | 'down' } = {}
): number => {
    const grid = gridOf(track);
    if (!grid) return t;
    const step = grid.period * beats;
    const k = (t - grid.bar) / step;
    const n = direction === 'up' ? Math.ceil(k - 1e-6) : direction === 'down' ? Math.floor(k + 1e-6) : Math.round(k);
    return grid.bar + n * step;
};

/** Beat times of a track between `from` and `to` (seconds). */
export const beatTimes = (track: TrackMeta, from: number, to: number): { t: number; downbeat: boolean }[] => {
    const grid = gridOf(track);
    if (!grid) return [];
    const first = Math.ceil((Math.max(from, 0) - grid.bar) / grid.period - 1e-6);
    const out: { t: number; downbeat: boolean }[] = [];
    for (let n = first; ; n++) {
        const t = grid.bar + n * grid.period;
        if (t > to) break;
        if (t >= 0) out.push({ t, downbeat: n % 4 === 0 });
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
    length = Math.min(MAX_TRANSITION_SECONDS, Math.max(0, length));
    const resolved: ResolvedTransition = {
        preset: spec.preset,
        automation: pinEnds(spec.automation),
        length,
        outroTrim: spec.outroTrim || 0,
        introSkip: Math.max(-length, musicStart(incoming) + (spec.introSkip || 0))
    };
    if (tempo) resolved.tempo = tempo;
    return resolved;
};

/** Seconds into the blend at which the incoming track is first heard. */
const entrySeconds = (spec: Pick<ResolvedTransition, 'automation' | 'length'>): number =>
    entryPoint(spec.automation.volume.lane.in) * spec.length;

/** The transition at another length (or shape): the incoming track is still first heard at the same spot of its music. */
export const reshape = <T extends ResolvedTransition>(spec: T, change: Partial<Pick<T, 'automation' | 'length'>>): T => {
    const next = { ...spec, ...change };
    return { ...next, introSkip: Math.max(-next.length, spec.introSkip + entrySeconds(spec) - entrySeconds(next)) };
};

/** A stored transition with something about its length or shape changed (see reshape). */
export const adjust = (
    spec: TransitionSpec,
    change: Partial<TransitionSpec>,
    outgoing: TrackMeta,
    incoming: TrackMeta
): TransitionSpec => {
    const next = { ...spec, ...change };
    const { automation, length } = materialize(next, outgoing, incoming);
    const { introSkip } = reshape(materialize(spec, outgoing, incoming), { automation, length });
    return { ...next, introSkip: introSkip - musicStart(incoming) };
};

/** Both tracks on the beat: the blend starts on a bar line and the incoming track is first heard on a beat. */
const onBeat = (spec: ResolvedTransition, incoming: TrackMeta): ResolvedTransition => {
    const entry = entrySeconds(spec);
    const heard = spec.introSkip + entry;
    const beat = Math.abs(heard - musicStart(incoming)) < 1e-6 ? firstBeat(incoming) : snapToGrid(incoming, heard);
    return { ...spec, introSkip: Math.max(-spec.length, beat - entry), beatSync: true };
};

/** The stored cue points that put `spec` on the beat of both tracks (what onBeat does when it plays). */
export const alignCues = (spec: TransitionSpec, outgoing: TrackMeta, incoming: TrackMeta): Pick<TransitionSpec, 'outroTrim' | 'introSkip'> => {
    const resolved = onBeat(materialize(spec, outgoing, incoming), incoming);
    const duration = outgoing.analysis?.duration;
    if (!duration) return { outroTrim: spec.outroTrim, introSkip: resolved.introSkip - musicStart(incoming) };
    const { mixOut } = planMixOut(outgoing, duration, resolved, resolved.tempo?.rate ?? 1);
    return { outroTrim: musicEnd(outgoing, duration) - mixOut, introSkip: resolved.introSkip - musicStart(incoming) };
};

/** The automatic transition between two tracks as a starting point for the DJ, with its cue points spelled out. */
export const suggestTransition = (outgoing: TrackMeta, incoming: TrackMeta): TransitionSpec => {
    const { auto, ...spec } = autoTransition(outgoing, incoming);
    return { ...spec, ...alignCues(spec, outgoing, incoming) };
};

/** Tempos this close (relative) stay together for the length of a blend. */
const STEADY_TEMPO = 0.003;

/**
 * How far the incoming track's beats are behind (+) or ahead of (−) the
 * outgoing one's as it comes in, seconds as heard. Null when a beat grid is
 * unknown or the tempos differ. `blendStart` is on the outgoing track.
 */
export const beatGap = (
    spec: ResolvedTransition, outgoing: TrackMeta, incoming: TrackMeta, blendStart: number
): number | null => {
    const [a, b] = [gridOf(outgoing), gridOf(incoming)];
    if (!a || !b) return null;
    const rate = spec.tempo?.rate ?? 1;
    const outPeriod = a.period / rate;
    const ratio = Math.log2(outPeriod / b.period); // whole at the same, half or double tempo
    if (Math.abs(ratio - Math.round(ratio)) > Math.log2(1 + STEADY_TEMPO)) return null;
    const entry = entrySeconds(spec);
    const untilOut = (a.offset - blendStart - entry * rate) / rate;
    const untilIn = b.offset - spec.introSkip - entry;
    const beat = Math.min(outPeriod, b.period);
    const gap = untilIn - untilOut;
    return gap - Math.round(gap / beat) * beat;
};

/** `spec` for any other pair of tracks: the same transition, from the end of one into the start of the other. */
export const forOtherTracks = (spec: TransitionSpec, outgoing: TrackMeta, incoming: TrackMeta): TransitionSpec => ({
    ...spec,
    outroTrim: 0,
    introSkip: -entrySeconds(materialize(spec, outgoing, incoming))
});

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
        if (start > 1) {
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
 *  - tempos that can be matched and harmonically compatible → 8-bar DJ blend: overlap,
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
    const custom = settings.mixEnabled ? incoming.transition : undefined;
    if (custom && !custom.auto) {
        const spec = materialize(custom, outgoing, incoming);
        const moved = !!custom.fromVideoId && custom.fromVideoId !== outgoing.videoId;
        return moved ? onBeat(spec, incoming) : spec;
    }
    if (custom || settings.mode === 'automix') {
        return onBeat(materialize(autoTransition(outgoing, incoming), outgoing, incoming), incoming);
    }
    const start = musicStart(incoming);
    switch (settings.mode) {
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
        default:
            return null;
    }
};

/** Whether the next track should be warmed up on the spare deck. */
export const wantsPreload = (settings: MixSettings, next: { transition?: TransitionSpec } | undefined): boolean =>
    !!next && (settings.mode !== 'off' || (settings.mixEnabled && !!next.transition));

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "8 bars", "2 bars 1 beat", "3 beats" or "6s". */
export const describeLength = ({ bars, seconds }: Pick<TransitionSpec, 'bars' | 'seconds'>): string => {
    if (!bars) return `${seconds ?? 0}s`;
    const whole = Math.floor(bars);
    const beats = Math.round((bars - whole) * 4);
    return [whole && plural(whole, 'bar'), beats && plural(beats, 'beat')].filter(Boolean).join(' ');
};

/** Short human label, e.g. "Fade · 8 bars" or "Cut". */
export const describeSpec = (spec: TransitionSpec): string => {
    const name = PRESET_LABELS[spec.preset];
    if (spec.preset === 'cut' && !spec.bars && !spec.seconds) return name;
    return `${name} · ${describeLength(spec)}${spec.tempo ? ' · Sync' : ''}`;
};

export const describeMode = (settings: MixSettings): string => {
    switch (settings.mode) {
        case 'off': return 'Standard';
        case 'gapless': return 'Gapless';
        case 'crossfade': return `Crossfade ${settings.crossfadeSeconds}s`;
        case 'automix': return 'Automix';
    }
};

