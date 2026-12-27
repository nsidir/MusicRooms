import { RoomVideoState } from '../sync/SyncManager';
import type { Automation, MixPreset } from './automation';

/** Compact audio analysis attached to tracks by the server (see analysis service). */
export interface TrackAnalysis {
    duration: number;
    /** Where the music starts / ends (silence and fade tails trimmed), seconds. */
    audioStart: number;
    audioEnd: number;
    bpm: number | null;
    /** Phase of the beat grid: time of a beat within the first beat period, seconds. */
    beatOffset: number | null;
    key: string | null;
}

/** Full analysis with waveform, fetched on demand for the mix editor. */
export interface FullAnalysis extends TrackAnalysis {
    videoId: string;
    keyConfidence?: number;
    waveform: {
        /** Points per second. */
        pps: number;
        /** 0..100 per point. */
        peaks: number[];
        /** Share of energy below ~200 Hz / above ~2.5 kHz, 0..100 per point. */
        low: number[];
        high: number[];
    };
}

/** Room-wide playback transition mode (Spotify-style "Track transitions"). */
export type MixMode = 'off' | 'gapless' | 'crossfade' | 'automix';

/** A length in 4/4 bars, in steps of a beat (0.25). */
export type Bars = number;
/** Tempo ramps come in whole musical phrases. */
export type RampBars = 1 | 2 | 4 | 8 | 16;
/** Bars at the matched tempo before the blend starts (0 = reach it exactly at the blend). */
export type HoldBars = 0 | 1 | 2 | 4 | 8;

/**
 * Beat-matching: before the blend, ramp the outgoing track's tempo to the
 * incoming track's (from their BPMs), so the two play beat-for-beat. Bars are
 * the outgoing track's own; the ramp ends `holdBars` before the blend starts.
 */
export interface TempoMatchSpec {
    rampBars: RampBars;
    holdBars?: HoldBars;
}

/** A tempo match resolved against both tracks' BPMs. Buffer seconds of the outgoing track. */
export interface ResolvedTempo {
    /** Playback rate the outgoing track ends on (incoming BPM / outgoing BPM, half/double-time aware). */
    rate: number;
    /** Outgoing audio the ramp covers, seconds. */
    ramp: number;
    /** Outgoing audio between the end of the ramp and the blend start, seconds. */
    hold: number;
}

export interface MixSettings {
    mode: MixMode;
    crossfadeSeconds: number;
    /** Honor per-track custom transitions ("Mix" toggle). */
    mixEnabled: boolean;
}

/** A transition as stored on the incoming queue item (length may be in bars). */
export interface TransitionSpec {
    /** Which top-level preset produced the automation ('custom' once edited). */
    preset: MixPreset;
    /** Volume / EQ / filter / effect lanes for both decks (see automation.ts). */
    automation: Automation;
    bars?: Bars;
    seconds?: number;
    /**
     * Where the blend ends: seconds before the outgoing track's music ends
     * (analysed end, or the raw end without analysis). Negative = into the silence.
     */
    outroTrim: number;
    /**
     * Where the incoming track is at the start of the blend: seconds after its
     * music starts. Negative = it starts playing that much later, during the blend.
     */
    introSkip: number;
    /** "Auto-mix queue": worked out from both tracks when it plays, like Automix. */
    auto?: boolean;
    /** The outgoing track the cue points were set against; next to another one they are put back on the beat. */
    fromVideoId?: string;
    /** Beat-match the outgoing track to the incoming one before the blend. */
    tempo?: TempoMatchSpec;
}

/** A transition ready to play: length resolved to seconds. */
export interface ResolvedTransition {
    preset: MixPreset;
    automation: Automation;
    length: number;
    /** Seconds before the outgoing track's music end that the blend ends. */
    outroTrim: number;
    /**
     * Absolute position (seconds) of the incoming track at the start of the
     * blend. Negative = it starts from its beginning that much later.
     */
    introSkip: number;
    /** Snap the mix point to the outgoing track's bar grid at play time. */
    beatSync?: boolean;
    /** Tempo ramp of the outgoing track ahead of the blend (needs both BPMs and the audio engine). */
    tempo?: ResolvedTempo;
}

/** Server-scheduled blend between the outgoing and incoming decks. */
export interface RoomTransition {
    from: RoomVideoState;
    toUid: string;
    startAt: number; // server ms
    endsAt: number;  // server ms
    spec: ResolvedTransition;
}

/** The next mix as armed on the server, which starts it on time (see planMix.ts). */
export interface ArmedMix {
    id: string;
    fromUid: string;
    /** `startedAt` of the outgoing track's timeline the plan was made for. */
    startedAt: number;
    toUid: string;
    startAt: number; // server ms
    /** Server ms at which the tempo ramp starts, null without one. */
    tempoAt: number | null;
    /** Asked for with "Mix now". */
    now: boolean;
}

/** Anything with optional DJ metadata (queue items and the current track). */
export interface TrackMeta {
    videoId?: string;
    bpm?: number | null;
    key?: string | null;
    analysis?: TrackAnalysis | null;
}

export interface QueueItem extends TrackMeta {
    uid: string;
    videoId: string;
    title: string;
    transition?: TransitionSpec;
    /** 'cinema' = a queued film / episode (Cinema mode); absent = a YouTube track. */
    kind?: 'cinema';
    poster?: string | null;
    quality?: string | null;
    /** Personal-lists rooms: the next DJ's next song, on deck (from `djId`'s own list). */
    rotation?: boolean;
    djId?: string;
}

/** The queue up to the first film: what the DJ mixer may preload and blend into. */
export const mixableQueue = (queue: QueueItem[]): QueueItem[] => {
    const film = queue.findIndex(item => item.kind === 'cinema');
    return film < 0 ? queue : queue.slice(0, film);
};

export const DEFAULT_MIX_SETTINGS: MixSettings = {
    mode: 'off',
    crossfadeSeconds: 6,
    mixEnabled: true
};
