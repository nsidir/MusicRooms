/**
 * Pure scheduling helpers: shared-clock ↔ AudioContext time, lane → AudioParam
 * automation events, and source timelines. Only talks to `ParamLike`, so it's
 * testable with a fake param that records calls.
 */
import { sampleCurve, Point } from '../mix/automation';
import { Ramp, rampAdvance, rampRate, rampSeconds, TempoRamp } from '../sync/tempo';

/** The subset of AudioParam the engine uses. */
export interface ParamLike {
    value: number;
    setValueAtTime(value: number, time: number): unknown;
    linearRampToValueAtTime(value: number, time: number): unknown;
    cancelScheduledValues(time: number): unknown;
}

export type ParamEvent =
    | { type: 'set'; value: number; time: number }
    | { type: 'ramp'; value: number; time: number };

/** Default spacing of automation samples (s). */
export const AUTOMATION_STEP_S = 0.05;
/** Short ramp used on any hard start / stop / reschedule to avoid clicks (s). */
export const CLICK_RAMP_S = 0.008;
/** Fade-in of a start on the beat: too short to soften the beat, long enough not to click (s). */
export const ATTACK_RAMP_S = 0.003;
/** Back to flat when a blend is broken off (the DJ paused or jumped), without a jump (s). */
export const RELEASE_RAMP_S = 0.25;

/** Output latency to compensate for (so what we *hear* lines up with the room clock). */
export const outputLatencyOf = (ctx: { outputLatency?: number; baseLatency?: number }): number => {
    const l = ctx.outputLatency || ctx.baseLatency || 0;
    return Number.isFinite(l) && l > 0 ? l : 0;
};

/**
 * AudioContext time at which to schedule a sound that should be *heard* at
 * server time `serverMs`.
 */
export const serverToContextTime = (
    serverMs: number,
    nowServerMs: number,
    ctxNow: number,
    latency = 0
): number => ctxNow + (serverMs - nowServerMs) / 1000 - latency;

/** A clock snapshot: converts server ms → context seconds with one consistent "now". */
export interface TimeBase {
    ctxNow: number;
    serverNow: number;
    latency: number;
    toCtx(serverMs: number): number;
}

export const makeTimeBase = (ctxNow: number, serverNow: number, latency: number): TimeBase => ({
    ctxNow,
    serverNow,
    latency,
    toCtx: (serverMs: number) => serverToContextTime(serverMs, serverNow, ctxNow, latency)
});

/** Server ms that context time `ctxTime` corresponds to (inverse of toCtx). */
export const contextToServerTime = (base: TimeBase, ctxTime: number): number =>
    base.serverNow + (ctxTime - base.ctxNow + base.latency) * 1000;

/** A room tempo ramp on the context clock (what the source's playbackRate follows). */
export const rampToContext = (tempo: TempoRamp | null | undefined, base: TimeBase): Ramp | null =>
    tempo ? { ...rampSeconds(tempo), at: base.toCtx(tempo.at) } : null;

/** Identity of a tempo ramp: re-applied to a playing source only when this changes. */
export const tempoKey = (tempo: TempoRamp | null | undefined): string =>
    tempo ? `${tempo.at}:${tempo.length}:${tempo.rate}` : '';

/**
 * playbackRate automation for a source following `ramp` (context time), as
 * seen from `now`: hold 1 until the ramp, ramp linearly, then hold the target.
 */
export const planRate = (ramp: Ramp | null, now: number): ParamEvent[] => {
    if (!ramp) return [{ type: 'set', value: 1, time: now }];
    const end = ramp.at + Math.max(0, ramp.length);
    if (now >= end) return [{ type: 'set', value: ramp.rate, time: now }];
    const events: ParamEvent[] = [{ type: 'set', value: rampRate(ramp, now), time: now }];
    if (ramp.at > now) events.push({ type: 'set', value: 1, time: ramp.at });
    events.push(ramp.length > 0
        ? { type: 'ramp', value: ramp.rate, time: end }
        : { type: 'set', value: ramp.rate, time: end });
    return events;
};

/** Buffer position a source started at `startCtx` from `offset` has reached at `ctxTime` (before latency). */
export const sourcePosition = (offset: number, startCtx: number, ctxTime: number, ramp: Ramp | null = null): number =>
    offset + (ctxTime > startCtx ? rampAdvance(ramp, startCtx, ctxTime) : 0);

/**
 * A playing source's timeline: buffer position = ctxTime + k (once started).
 * Two timelines match when their k's agree; this is what the drift check compares.
 */
export const timelineConstant = (offset: number, startCtx: number): number => offset - startCtx;

/** Buffer position heard right now from a source started at `startCtx` with `offset`. */
export const heardPosition = (offset: number, startCtx: number, ctxNow: number, latency: number): number =>
    offset + Math.max(0, ctxNow - latency - startCtx);

/**
 * When and where to start a source so its timeline matches a room timeline
 * (buffer `position` at server time `startedAt`, sped up by `tempo` if set),
 * never earlier than `minCtx`.
 */
export const startPoint = (
    position: number,
    startedAt: number,
    base: TimeBase,
    minCtx: number,
    tempo?: TempoRamp | null
): { when: number; offset: number } => {
    const anchor = base.toCtx(startedAt);
    if (anchor >= minCtx) return { when: anchor, offset: position };
    if (!tempo) return { when: minCtx, offset: position + (minCtx - anchor) };
    const ramp = rampSeconds(tempo);
    return {
        when: minCtx,
        offset: position + rampAdvance(ramp, startedAt / 1000, contextToServerTime(base, minCtx) / 1000)
    };
};

/** Sample times (as x in 0..1) for a lane: a uniform grid plus every breakpoint. */
export const sampleXs = (points: Point[], length: number, step = AUTOMATION_STEP_S): number[] => {
    const xs = new Set<number>([0, 1]);
    if (length > 0) {
        const n = Math.max(1, Math.ceil(length / step));
        for (let i = 1; i < n; i++) xs.add(i / n);
    }
    for (const [x] of points) if (x > 0 && x < 1) xs.add(x);
    return [...xs].sort((a, b) => a - b);
};

/**
 * Automation events that make a param follow `points` (mapped through `map`)
 * across a blend starting at context time `blendStart` and lasting `length` s,
 * as seen from context time `now` (the part already in the past is skipped).
 * Before the blend the param holds the lane's start value; after it, the end value.
 */
export const planLane = (
    points: Point[],
    map: (y: number) => number,
    blendStart: number,
    length: number,
    now: number,
    step = AUTOMATION_STEP_S
): ParamEvent[] => {
    const at = (x: number) => map(sampleCurve(points, x));

    if (length <= 0) {
        if (now >= blendStart) return [{ type: 'set', value: at(1), time: now }];
        return [
            { type: 'set', value: at(0), time: now },
            { type: 'set', value: at(1), time: blendStart }
        ];
    }

    const end = blendStart + length;
    if (now >= end) return [{ type: 'set', value: at(1), time: now }];

    const xNow = Math.max(0, (now - blendStart) / length);
    const events: ParamEvent[] = [{ type: 'set', value: at(xNow), time: now }];
    // Anchor the first ramp at the blend start (otherwise it would start at `now`)
    if (blendStart > now) events.push({ type: 'set', value: at(0), time: blendStart });

    for (const x of sampleXs(points, length, step)) {
        const time = blendStart + x * length;
        // x = 0 is covered by the anchor / current-value event above
        if (x === 0 || time <= now) continue;
        events.push({ type: 'ramp', value: at(x), time });
    }
    return events;
};

/** Constant value from `now` on, reached with a short ramp (no click). */
export const planHold = (value: number, now: number, ramp = CLICK_RAMP_S): ParamEvent[] => [
    { type: 'ramp', value, time: now + ramp }
];

/** Cross-fade between YouTube audio and the engine when DJ Mix is toggled mid-track (s). */
export const HANDOVER_FADE_S = 0.15;

/**
 * Gain envelope of one source ("voice"): a fade-in of `fadeIn` seconds at its
 * start (0 = none, sample-exact) and a short fade-out ending exactly at its
 * stop time, as seen from `now`.
 */
export const voiceEnvelope = (
    when: number,
    fadeIn: number,
    stopAt: number | null,
    now: number,
    ramp = CLICK_RAMP_S
): ParamEvent[] => {
    const events: ParamEvent[] = [];
    const fullAt = when + Math.max(0, fadeIn);
    if (fadeIn > 0 && now < when) {
        events.push({ type: 'set', value: 0, time: when }, { type: 'ramp', value: 1, time: fullAt });
    } else if (fadeIn > 0 && now < fullAt) {
        events.push({ type: 'ramp', value: 1, time: fullAt });
    } else {
        events.push({ type: 'set', value: 1, time: now });
    }
    if (stopAt !== null) {
        const fadeFrom = Math.max(now, fullAt, stopAt - ramp);
        events.push({ type: 'set', value: 1, time: fadeFrom }, { type: 'ramp', value: 0, time: Math.max(fadeFrom, stopAt) });
    }
    return events;
};

/**
 * What we last scheduled on each param, from a known starting point, so its
 * value at any moment can be computed without asking the browser: reading
 * `AudioParam.value` during automation is unreliable (Firefox reports the last
 * scheduled target, not the value right now), and a wrong reading pinned as
 * "current" jumps the gain, e.g. straight to full volume mid fade-in.
 */
interface ParamHistory {
    from: { value: number; time: number };
    events: ParamEvent[];
}
const histories = new WeakMap<ParamLike, ParamHistory>();

/** Value of an automation timeline at time `t` (Web Audio semantics for set / linear ramp). */
export const automationValueAt = (from: { value: number; time: number }, events: ParamEvent[], t: number): number => {
    let cur = from;
    for (const e of events) {
        if (e.time <= t) {
            cur = { value: e.value, time: e.time };
            continue;
        }
        if (e.type === 'ramp' && e.time > cur.time) {
            return cur.value + ((e.value - cur.value) * (t - cur.time)) / (e.time - cur.time);
        }
        break; // a future 'set' doesn't affect the value yet
    }
    return cur.value;
};

/** The param's value at `now`: from our own record when we have one, else what the browser reports. */
export const paramValueAt = (param: ParamLike, now: number): number => {
    const h = histories.get(param);
    const v = h ? automationValueAt(h.from, h.events, now) : param.value;
    return Number.isFinite(v) ? v : param.value;
};

/**
 * Replace a param's future automation with `events`. Cancelling mid-ramp
 * snaps a param back to the ramp's start value, so pin the value it has right
 * now (computed, see ParamHistory) before scheduling. `current` overrides that
 * (e.g. a brand-new voice that must start from silence).
 */
export const applyEvents = (param: ParamLike, events: ParamEvent[], now: number, current?: number) => {
    const held = current ?? paramValueAt(param, now);
    param.cancelScheduledValues(now);
    const first = events[0];
    const pin = !first || first.type === 'ramp' || first.time > now;
    if (pin) param.setValueAtTime(held, now);
    for (const e of events) {
        if (e.type === 'set') param.setValueAtTime(e.value, e.time);
        else param.linearRampToValueAtTime(e.value, e.time);
    }
    histories.set(param, { from: { value: pin ? held : first.value, time: now }, events });
};
