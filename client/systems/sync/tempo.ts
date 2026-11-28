/**
 * Tempo ramps on a track's room timeline (beat-matching a mix).
 *
 * A ramp plays the track at normal speed until `at`, changes the playback rate
 * linearly to `rate` over `length` seconds, then holds it. Every client (and
 * the audio engine's sources) derives the buffer position from the same
 * closed form, so a ramping track stays in sync like any other:
 *
 *   position(t) = position + (t − startedAt) + E(t) − E(startedAt)
 *   E(t)        = ∫ (rate(τ) − 1) dτ up to t   (the "extra" seconds the ramp adds)
 *
 * The rate is a plain resampling rate: pitch follows tempo (like a turntable).
 *
 * Pure; times are seconds unless a name says otherwise.
 */

/** A tempo ramp as stored on a room track: `at` in server ms, `length` in s. */
export interface TempoRamp {
    at: number;
    length: number;
    rate: number;
}

/** Same ramp on a seconds clock (server seconds or AudioContext time). */
export interface Ramp {
    at: number;
    length: number;
    rate: number;
}

/** Largest tempo change a mix may apply (±16%, the wide range of a CDJ pitch fader). */
export const MAX_TEMPO_SHIFT = 0.16;

/** A room ramp on the server-seconds clock. */
export const rampSeconds = (tempo: TempoRamp): Ramp => ({ at: tempo.at / 1000, length: tempo.length, rate: tempo.rate });

/** Extra buffer seconds the ramp has added by time `t` (E(t) above). */
export const rampExcess = (ramp: Ramp | null | undefined, t: number): number => {
    if (!ramp) return 0;
    const s = t - ramp.at;
    if (s <= 0) return 0;
    const d = ramp.rate - 1;
    if (ramp.length <= 0) return d * s;
    if (s < ramp.length) return (d * s * s) / (2 * ramp.length);
    return d * (ramp.length / 2 + (s - ramp.length));
};

/** Playback rate at time `t`. */
export const rampRate = (ramp: Ramp | null | undefined, t: number): number => {
    if (!ramp || t <= ramp.at) return 1;
    if (ramp.length <= 0 || t >= ramp.at + ramp.length) return ramp.rate;
    return 1 + ((ramp.rate - 1) * (t - ramp.at)) / ramp.length;
};

/** Buffer seconds played between `t0` and `t1` (t1 ≥ t0). */
export const rampAdvance = (ramp: Ramp | null | undefined, t0: number, t1: number): number =>
    t1 - t0 + rampExcess(ramp, t1) - rampExcess(ramp, t0);

/** The time at which `distance` buffer seconds have played since `t0` (inverse of rampAdvance). */
export const rampTimeToAdvance = (ramp: Ramp | null | undefined, t0: number, distance: number): number => {
    if (distance <= 0) return t0;
    if (!ramp) return t0 + distance;
    const slowest = Math.min(1, ramp.rate);
    let lo = t0;
    let hi = t0 + distance / Math.max(0.01, slowest) + 1e-6;
    // Monotonic (the rate is always > 0): bisect to well under a sample
    for (let i = 0; i < 64 && hi - lo > 1e-7; i++) {
        const mid = (lo + hi) / 2;
        if (rampAdvance(ramp, t0, mid) < distance) lo = mid;
        else hi = mid;
    }
    return hi;
};

/** The parts of a room track's timeline the position depends on. */
export interface Timeline {
    position: number;
    startedAt: number; // server ms
    paused: boolean;
    tempo?: TempoRamp | null;
}

/** Buffer position of a room timeline at server time `nowMs`. */
export const timelinePosition = (state: Timeline, nowMs: number): number => {
    if (state.paused) return Math.max(0, state.position);
    if (nowMs <= state.startedAt) return Math.max(0, state.position);
    const ramp = state.tempo ? rampSeconds(state.tempo) : null;
    return Math.max(0, state.position + rampAdvance(ramp, state.startedAt / 1000, nowMs / 1000));
};

/** Playback rate of a room timeline at server time `nowMs`. */
export const timelineRate = (state: Timeline, nowMs: number): number =>
    state.paused || !state.tempo ? 1 : rampRate(rampSeconds(state.tempo), nowMs / 1000);

/** Server ms at which a playing timeline reaches buffer position `target` (null when paused). */
export const timeAtPosition = (state: Timeline, target: number): number | null => {
    if (state.paused) return null;
    const ramp = state.tempo ? rampSeconds(state.tempo) : null;
    return rampTimeToAdvance(ramp, state.startedAt / 1000, target - state.position) * 1000;
};

/** Real seconds a linear ramp from rate 1 to `rate` takes to cover `distance` s of audio. */
export const rampDuration = (distance: number, rate: number): number => (2 * Math.max(0, distance)) / (1 + rate);

/** Semitones a resampling rate shifts the pitch by. */
export const rateSemitones = (rate: number): number => 12 * Math.log2(rate);
