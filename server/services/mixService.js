/*
 * DJ mix model: validation + defaults for track transitions.
 *
 * Each client plays two "decks". A transition carries automation lanes for
 * both (volume, 3-band EQ, low/high-pass filter, effect), applied against the
 * shared server clock so every listener hears the same blend. The audio
 * engine applies all lanes; the YouTube-player fallback only the volume lane.
 *
 * Room-level settings (DJ controlled):
 *   mixSettings: {
 *     mode: 'off' | 'gapless' | 'crossfade' | 'automix',
 *     crossfadeSeconds: number,   // used by 'crossfade' mode
 *     mixEnabled: boolean         // honor per-track custom transitions
 *   }
 *
 * Per-track custom transition (stored on the *incoming* queue item):
 *   transition: {
 *     preset: one of PRESETS,
 *     automation: {                 // see client/systems/mix/automation.ts
 *       volume: { shape, lane },
 *       eq:     { shape, low: lane, mid: lane, high: lane },
 *       filter: { shape, outType, inType, lane },  // types: 'lowpass' | 'highpass' | null
 *       effect: { shape, start?, beats? }  // on the outgoing track: progress it sets in at, echo spacing
 *     },                            // lane = { out: [[x, y], ...], in: [[x, y], ...] }, x and y in 0..1
 *                                   // (`out` starts and `in` ends at 1: tracks play as they are outside the blend)
 *     bars?: number,              // length in bars, in steps of a beat (needs the outgoing BPM)
 *     seconds?: number,           // length in seconds (fallback / no BPM)
 *     outroTrim: number,          // seconds before the outgoing track's music ends that the blend ends
 *     introSkip: number,          // seconds after the incoming track's music starts that it is at
 *                                 // as the blend starts (both relative to the analysed audio bounds,
 *                                 // or the raw start/end without analysis; negative = include some
 *                                 // silence, or come in during the blend)
 *     auto?: boolean,             // "Auto-mix queue": clients work it out from both tracks when it plays
 *     fromVideoId?: string,       // the outgoing track the cue points were set against
 *     tempo?: {                   // beat-match: ramp the outgoing track to the incoming tempo
 *       rampBars: 1 | 2 | 4 | 8 | 16,   // ramp length, outgoing bars
 *       holdBars?: 0 | 1 | 2 | 4 | 8    // bars at the matched tempo before the blend
 *     }
 *   }
 *
 * Tempo ramp on a playing track (set by the DJ client ahead of a beat-matched mix):
 *   currentVideo.tempo: { at, length, rate }
 *     normal speed until `at` (server ms), linear to `rate` over `length` s, then held.
 *     Clients integrate it into the expected playhead (client/systems/sync/tempo.ts).
 *     Dropped by pause / resume / seek; carried into `transition.from` by a mix.
 *
 * The next mix, worked out by the DJ's client and armed here (see client/systems/mix/planMix.ts):
 *   mixPlan: { id, fromUid, startedAt, toUid, startAt, tempo, transition, now }
 *     `startedAt` names the outgoing track's timeline, so a pause, seek or skip voids the
 *     plan, as does another track coming next. The server applies its tempo ramp and starts
 *     it on time by itself (see nextMixStep), whatever the DJ's device is doing by then.
 *
 * A started transition stores the resolved spec (length in seconds) on the room:
 *   transition: { from, toUid, startAt, endsAt, spec, undo }
 *     `undo` (never broadcast) puts the next track back if the DJ pauses, seeks or skips
 *     before the blend has started.
 */

const MODES = ['off', 'gapless', 'crossfade', 'automix'];
const PRESETS = ['auto', 'fade', 'rise', 'blend', 'bass', 'sweep', 'cut', 'echo', 'wash', 'brake', 'drop', 'custom'];
const VOLUME_SHAPES = ['smooth_crossfade', 'overlap', 'fade_in_fade_out', 'cut_in_fade_out', 'fade_in_cut_out', 'center_cut', 'end_cut', 'custom'];
const EQ_SHAPES = ['none', 'center_bass_swap', 'end_bass_swap', 'start_bass_swap', 'three_band_fade', 'quick_bass_cut', 'long_bass_cut', 'custom'];
const FILTER_SHAPES = ['none', 'lpf_in', 'lpf_out', 'lpf_in_lpf_out', 'lpf_in_hpf_out', 'hpf_in', 'hpf_out', 'hpf_in_hpf_out', 'hpf_in_lpf_out', 'custom'];
const FILTER_TYPES = ['lowpass', 'highpass'];
const EFFECT_SHAPES = ['none', 'echo_out', 'reverb_out', 'brake'];
const ECHO_BEATS = [0.25, 0.5, 0.75, 1, 2];
const MAX_EFFECT_START = 0.95;
const MAX_BARS = 32;
const RAMP_BARS = [1, 2, 4, 8, 16];
const HOLD_BARS = [0, 1, 2, 4, 8];
const MAX_LANE_POINTS = 32;

const MAX_TRANSITION_SECONDS = 64;
const MIN_CUE_SECONDS = -MAX_TRANSITION_SECONDS; // a track may come in as late as the end of the blend
const MAX_START_POSITION = 15 * 60; // absolute start position of an incoming track
const MAX_CUE_SECONDS = MAX_START_POSITION;
const MAX_CROSSFADE_SECONDS = 12;
const MAX_TEMPO_SHIFT = 0.16;       // ±16% playback rate (client: sync/tempo.ts)
const MAX_RAMP_SECONDS = 120;

// How far ahead of "now" a transition may be scheduled. The lower bound gives
// every client time to receive the new room state before the blend starts.
const MIN_START_LEAD_MS = 400;
const MAX_START_LEAD_MS = 6000;
// An armed mix is put on screen this far ahead of its start
const PLAN_LEAD_MS = 2000;
const MAX_PLAN_AHEAD_MS = 24 * 3600 * 1000;

const DEFAULT_MIX_SETTINGS = Object.freeze({
    mode: 'off',
    crossfadeSeconds: 6,
    mixEnabled: true
});

const clampNumber = (value, min, max, fallback) => {
    const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
    return Math.min(max, Math.max(min, n));
};

const sanitizeMixSettings = (input, current = DEFAULT_MIX_SETTINGS) => {
    const src = input && typeof input === 'object' ? input : {};
    return {
        mode: MODES.includes(src.mode) ? src.mode : current.mode,
        crossfadeSeconds: Math.round(clampNumber(src.crossfadeSeconds, 1, MAX_CROSSFADE_SECONDS, current.crossfadeSeconds)),
        mixEnabled: typeof src.mixEnabled === 'boolean' ? src.mixEnabled : current.mixEnabled
    };
};

// To the millisecond: beats a few ms apart are heard as two
const roundCue = (n) => Math.round(n * 1000) / 1000;

const FLAT_CURVE = [[0, 1], [1, 1]];

/** A lane curve: up to MAX_LANE_POINTS [x, y] pairs in 0..1, sorted by x. */
const sanitizeCurve = (points, fallback = FLAT_CURVE) => {
    if (!Array.isArray(points)) return fallback;
    const clean = points
        .filter(p => Array.isArray(p) && p.length === 2 && p.every(v => typeof v === 'number' && Number.isFinite(v)))
        .slice(0, MAX_LANE_POINTS)
        .map(([x, y]) => [Math.min(1, Math.max(0, Math.round(x * 1000) / 1000)), Math.min(1, Math.max(0, Math.round(y * 1000) / 1000))])
        .sort((a, b) => a[0] - b[0]);
    return clean.length ? clean : fallback;
};

const sanitizeLane = (lane) => {
    const out = sanitizeCurve(lane?.out);
    const into = sanitizeCurve(lane?.in);
    return {
        out: [[0, 1], ...(out[0][0] === 0 ? out.slice(1) : out)].slice(0, MAX_LANE_POINTS),
        in: [...(into[into.length - 1][0] === 1 ? into.slice(0, -1) : into).slice(0, MAX_LANE_POINTS - 1), [1, 1]]
    };
};

const sanitizeEffect = (input) => {
    const effect = { shape: pick(input?.shape, EFFECT_SHAPES, 'none') };
    if (effect.shape === 'none') return effect;
    if (typeof input.start === 'number') effect.start = clampNumber(input.start, 0, MAX_EFFECT_START, 0);
    if (ECHO_BEATS.includes(input.beats)) effect.beats = input.beats;
    return effect;
};

const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);

/** Validate transition automation; missing parts fall back to "no change" (flat). */
const sanitizeAutomation = (input) => {
    const a = input && typeof input === 'object' ? input : {};
    return {
        volume: {
            shape: pick(a.volume?.shape, VOLUME_SHAPES, 'custom'),
            lane: sanitizeLane(a.volume?.lane)
        },
        eq: {
            shape: pick(a.eq?.shape, EQ_SHAPES, 'none'),
            low: sanitizeLane(a.eq?.low),
            mid: sanitizeLane(a.eq?.mid),
            high: sanitizeLane(a.eq?.high)
        },
        filter: {
            shape: pick(a.filter?.shape, FILTER_SHAPES, 'none'),
            outType: pick(a.filter?.outType, FILTER_TYPES, null),
            inType: pick(a.filter?.inType, FILTER_TYPES, null),
            lane: sanitizeLane(a.filter?.lane)
        },
        effect: sanitizeEffect(a.effect)
    };
};

/** Beat-match settings of a stored transition, or null. */
const sanitizeTempoMatch = (input) => {
    if (!input || typeof input !== 'object' || !RAMP_BARS.includes(input.rampBars)) return null;
    const tempo = { rampBars: input.rampBars };
    if (HOLD_BARS.includes(input.holdBars) && input.holdBars > 0) tempo.holdBars = input.holdBars;
    return tempo;
};

/** Validate a tempo ramp ({ at, length, rate }), without judging when it starts. Returns null if unusable. */
const sanitizeRamp = (input) => {
    if (!input || typeof input !== 'object') return null;
    const { at, rate, length } = input;
    if (typeof at !== 'number' || !Number.isFinite(at)) return null;
    if (typeof rate !== 'number' || !Number.isFinite(rate) || Math.abs(rate - 1) > MAX_TEMPO_SHIFT + 1e-9) return null;
    if (typeof length !== 'number' || !Number.isFinite(length) || length < 0) return null;
    return {
        at: Math.round(at),
        length: Math.round(Math.min(MAX_RAMP_SECONDS, length) * 1000) / 1000,
        rate: Math.round(rate * 1e6) / 1e6
    };
};

/** A tempo ramp to apply right away: its start is clamped into the scheduling window. */
const sanitizeTempoRamp = (input, now = Date.now()) => {
    const ramp = sanitizeRamp(input && { ...input, at: clampStartAt(input.at, now) });
    return ramp && { ...ramp, at: Math.round(ramp.at) };
};

/** Validate a stored (unresolved) per-track transition. Returns null if unusable. */
const sanitizeTransition = (input) => {
    if (!input || typeof input !== 'object') return null;
    if (!PRESETS.includes(input.preset) || !input.automation) return null;

    const spec = {
        preset: input.preset,
        automation: sanitizeAutomation(input.automation),
        outroTrim: roundCue(clampNumber(input.outroTrim, MIN_CUE_SECONDS, MAX_CUE_SECONDS, 0)),
        introSkip: roundCue(clampNumber(input.introSkip, MIN_CUE_SECONDS, MAX_CUE_SECONDS, 0))
    };
    if (typeof input.bars === 'number' && input.bars > 0 && input.bars <= MAX_BARS) {
        spec.bars = Math.max(1, Math.round(input.bars * 4)) / 4;
    }
    if (typeof input.seconds === 'number') {
        spec.seconds = clampNumber(input.seconds, 0, MAX_TRANSITION_SECONDS, 0);
    }
    if (spec.bars === undefined && spec.seconds === undefined) {
        spec.seconds = spec.preset === 'cut' ? 0 : 6;
    }
    if (input.auto === true) spec.auto = true;
    if (VIDEO_ID.test(input.fromVideoId)) spec.fromVideoId = input.fromVideoId;
    const tempo = sanitizeTempoMatch(input.tempo);
    if (tempo) spec.tempo = tempo;
    return spec;
};

/** Validate a resolved transition (what actually plays): length is in seconds. */
const sanitizeResolvedTransition = (input) => {
    if (!input || typeof input !== 'object') return null;
    if (!PRESETS.includes(input.preset) || !input.automation) return null;
    return {
        preset: input.preset,
        automation: sanitizeAutomation(input.automation),
        length: clampNumber(input.length, 0, MAX_TRANSITION_SECONDS, 0),
        // absolute position (seconds) of the incoming track as the blend starts (negative = it starts that much later)
        introSkip: roundCue(clampNumber(input.introSkip, -MAX_TRANSITION_SECONDS, MAX_START_POSITION, 0))
    };
};

const isId = (v) => typeof v === 'string' && v.length > 0 && v.length <= 100;

/** Validate a mix to arm (see mixPlan above). Returns null if unusable. */
const sanitizeMixPlan = (input, now = Date.now()) => {
    if (!input || typeof input !== 'object') return null;
    const { id, fromUid, toUid, startedAt, startAt } = input;
    if (![id, fromUid, toUid].every(isId) || !Number.isFinite(startedAt)) return null;
    if (!Number.isFinite(startAt) || startAt < now || startAt > now + MAX_PLAN_AHEAD_MS) return null;
    const transition = sanitizeResolvedTransition(input.transition);
    if (!transition) return null;
    return { id, fromUid, toUid, startedAt, startAt, transition, tempo: sanitizeRamp(input.tempo), now: input.now === true };
};

/** Whether the armed mix still belongs to what is playing and what comes next. */
const mixPlanFits = (room, plan = room.mixPlan) => {
    const cur = room.currentVideo;
    const next = room.queue[0];
    return !!plan && !!cur && !cur.paused && cur.kind !== 'cinema' && !!next && next.kind !== 'cinema'
        && plan.fromUid === cur.uid && plan.startedAt === cur.startedAt && plan.toUid === next.uid;
};

/** What the armed mix needs next, and when: its tempo ramp, then its start. Null without one. */
const nextMixStep = (room) => {
    if (!mixPlanFits(room)) return null;
    const { id, tempo, startAt } = room.mixPlan;
    const step = tempo && !room.currentVideo.tempo ? 'tempo' : 'start';
    return { id, step, at: (step === 'tempo' ? tempo.at : startAt) - PLAN_LEAD_MS };
};

const VIDEO_ID = /^[\w-]{11}$/;

const sanitizeBpm = (value) => {
    if (value === null) return null;
    if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
    if (value < 40 || value > 250) return undefined;
    return Math.round(value * 10) / 10;
};

// Musical key, as a note name ("C", "F#", "Bb", "Am", "C#m") or Camelot code ("8A").
const KEY_PATTERN = /^(?:[A-G](?:#|b)?m?|(?:[1-9]|1[0-2])[AB])$/;

const sanitizeKey = (value) => {
    if (value === null || value === '') return null;
    if (typeof value !== 'string') return undefined;
    const trimmed = value.trim();
    return KEY_PATTERN.test(trimmed) ? trimmed : undefined;
};

const clampStartAt = (startAt, now = Date.now()) =>
    clampNumber(startAt, now + MIN_START_LEAD_MS, now + MAX_START_LEAD_MS, now + MIN_START_LEAD_MS);

/** A transition is live until its blend has finished. */
const isTransitionActive = (transition, now = Date.now()) =>
    !!transition && typeof transition.endsAt === 'number' && now < transition.endsAt;

module.exports = {
    MODES,
    PRESETS,
    MAX_TEMPO_SHIFT,
    MIN_START_LEAD_MS,
    DEFAULT_MIX_SETTINGS,
    sanitizeMixSettings,
    sanitizeTransition,
    sanitizeTempoRamp,
    sanitizeAutomation,
    sanitizeResolvedTransition,
    sanitizeMixPlan,
    mixPlanFits,
    nextMixStep,
    sanitizeBpm,
    sanitizeKey,
    clampStartAt,
    isTransitionActive
};
