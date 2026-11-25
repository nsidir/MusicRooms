/**
 * Pure mappings from automation lane values (0..1, see mix/automation.ts) to
 * Web Audio parameter values. No Web Audio here, so it's unit-testable.
 */
import type { FilterType } from '../mix/automation';

/** EQ band kill depth: a band at y = 0 sits this far down. */
export const EQ_MIN_DB = -40;

/** Corner frequencies of the three-band EQ (lowshelf / peaking / highshelf). */
export const EQ_LOW_HZ = 200;
export const EQ_MID_HZ = 1000;
export const EQ_MID_Q = 0.7;
export const EQ_HIGH_HZ = 3500;

/** Filter sweep range (Hz). */
export const FILTER_MIN_HZ = 40;
export const FILTER_MAX_HZ = 18000;
/** Where a fully closed high-pass sits (only the top end left). */
export const HIGHPASS_CLOSED_HZ = 10000;
export const FILTER_Q = 0.8;

/** Echo-out: delay without a known tempo, feedback, and send ceiling. */
export const ECHO_DEFAULT_DELAY_S = 0.375;
export const ECHO_FEEDBACK = 0.45;
export const ECHO_SEND_LEVEL = 0.9;
/** The echo send ramps up over the last part of the blend (from this x on). */
export const ECHO_SEND_FROM = 0.75;
/** Longest delay the DelayNode is built for. */
export const ECHO_MAX_DELAY_S = 2;

const clamp01 = (y: number) => (Number.isFinite(y) ? Math.min(1, Math.max(0, y)) : 1);

/** EQ band level → shelf/peak gain in dB. 1 (or more) = flat, 0 = -40 dB. */
export const eqDb = (y: number): number => {
    if (!(y < 1)) return 0;
    if (y <= 0) return EQ_MIN_DB;
    return Math.max(EQ_MIN_DB, 20 * Math.log10(y));
};

/** Exponential interpolation between two frequencies, t = 0..1. */
const expLerp = (a: number, b: number, t: number) => a * Math.pow(b / a, t);

/** Lowpass cutoff for an openness y: 1 → 18 kHz (open), 0 → 40 Hz (closed). */
export const lowpassHz = (y: number): number => expLerp(FILTER_MIN_HZ, FILTER_MAX_HZ, clamp01(y));

/** Highpass cutoff for an openness y: 1 → 40 Hz (open), 0 → 10 kHz (closed). */
export const highpassHz = (y: number): number => expLerp(HIGHPASS_CLOSED_HZ, FILTER_MIN_HZ, clamp01(y));

/** Cutoffs of the deck's two filters for a lane value; a null type leaves both open. */
export const filterCutoffs = (type: FilterType | null, y: number): { highpass: number; lowpass: number } => ({
    highpass: type === 'highpass' ? highpassHz(y) : FILTER_MIN_HZ,
    lowpass: type === 'lowpass' ? lowpassHz(y) : FILTER_MAX_HZ
});

/** Deck gain for a volume lane value. */
export const volumeGain = (y: number): number => (Number.isFinite(y) ? Math.max(0, y) : 1);

/** Echo delay: one beat of the outgoing track, else a dotted-eighth-ish default. */
export const echoDelay = (bpm?: number | null): number => {
    if (!bpm || !Number.isFinite(bpm) || bpm <= 0) return ECHO_DEFAULT_DELAY_S;
    const beat = 60 / bpm;
    // Keep within the DelayNode's range and out of comb-filter territory
    return Math.min(ECHO_MAX_DELAY_S, Math.max(0.1, beat));
};

/** Echo send level as a lane (x = blend progress): silent, then rising over the last quarter. */
export const ECHO_SEND_LANE: [number, number][] = [[0, 0], [ECHO_SEND_FROM, 0], [1, 1]];
export const echoSendGain = (y: number): number => clamp01(y) * ECHO_SEND_LEVEL;
