/**
 * When and how the current track mixes into the next one, on the room clock.
 *
 * The DJ's client works this out as soon as both tracks are known and arms it
 * on the server (`plan_mix`), which starts it on time by itself: a tab in the
 * background or a dropped connection on the DJ's side can't make it late.
 */
import type { RoomVideoState } from '../sync/SyncManager';
import { rampDuration, TempoRamp, timeAtPosition, Timeline, timelinePosition } from '../sync/tempo';
import { MixOutPlan, musicEnd, planMixOut, reshape, resolveTransition, snapToGrid } from './resolve';
import { ArmedMix, MixSettings, QueueItem, ResolvedTransition } from './types';

/** Nothing is planned closer than this, so every client has the schedule in time (s). */
export const PLAN_LEAD_S = 1.2;
/** "Mix now" leaves a little more, so that a slow connection doesn't make it late (s). */
export const NOW_LEAD_S = 2;
/** Squeezing a late ramp below this would be a pitch jump rather than a ramp: skip matching instead (s). */
const MIN_RAMP_S = 1;
/** "Mix now" ramps the tempo over this many bars at most. */
const NOW_RAMP_BARS = 4;
/** Shortest track worth mixing out of (s). */
const MIN_TRACK_S = 10;
/** With less than this left of the outgoing track, it just plays to its end (s). */
const MIN_REST_S = 0.5;

/** What `plan_mix` sends. */
export interface MixPlan {
    /** Same id = same mix: the tracks, the outgoing timeline and the transition. */
    id: string;
    fromUid: string;
    startedAt: number;
    toUid: string;
    startAt: number;
    tempo: TempoRamp | null;
    transition: Pick<ResolvedTransition, 'preset' | 'automation' | 'length' | 'introSkip'>;
    now?: boolean;
}

export interface PlanInput {
    current: RoomVideoState;
    next: QueueItem;
    settings: MixSettings;
    /** Length of the outgoing track (s). */
    duration: number;
    /** Server time (ms). */
    now: number;
    /**
     * Where the DJ's YouTube player is (s), when that leads the room instead of
     * the audio engine; the tempo can't be ramped then.
     */
    playerPosition?: number;
    /** Not before this server time (ms): the blend that is still running. */
    notBefore?: number;
    /** Mix at the next bar line instead of at the end of the track. */
    immediately?: boolean;
}

const hash = (text: string): string => {
    let h = 5381;
    for (let i = 0; i < text.length; i++) h = (Math.imul(h, 33) ^ text.charCodeAt(i)) >>> 0;
    return h.toString(36);
};

/** Null when there is no transition between these tracks, or no room left for one. */
export const planMix = ({
    current, next, settings, duration, now, playerPosition, notBefore = 0, immediately = false
}: PlanInput): MixPlan | null => {
    const spec = resolveTransition(settings, current, next);
    if (!spec || !current.uid || current.paused || duration < MIN_TRACK_S) return null;

    const line: Timeline = playerPosition === undefined ? current
        : { position: playerPosition, startedAt: now, paused: false };
    const here = timelinePosition(line, Math.max(now + (immediately ? NOW_LEAD_S : PLAN_LEAD_S) * 1000, notBefore));
    if (here > duration - MIN_REST_S) return null;

    // The ramp up to the incoming tempo, or what is left of it
    let tempo: TempoRamp | null = null;
    let earliest = here;
    let rate = current.tempo?.rate ?? 1;
    if (immediately && current.tempo && playerPosition === undefined) {
        // Ramping already: the beats match once that is done
        earliest = Math.max(here, timelinePosition(line, current.tempo.at + current.tempo.length * 1000));
    }
    if (spec.tempo && !current.tempo && playerPosition === undefined) {
        const planned = planMixOut(current, duration, spec, spec.tempo.rate).ramp as NonNullable<MixOutPlan['ramp']>;
        const start = immediately ? here : Math.max(here, planned.start);
        const end = immediately
            ? here + Math.min(spec.tempo.ramp, (NOW_RAMP_BARS * 240) / (current.bpm as number))
            : planned.end;
        const length = rampDuration(end - start, spec.tempo.rate);
        if (length >= MIN_RAMP_S && end < duration - MIN_REST_S) {
            rate = spec.tempo.rate;
            tempo = { at: timeAtPosition(line, start) as number, length, rate };
            earliest = end;
        }
    }

    let { blendStart, length } = planMixOut(current, duration, spec, rate);
    if (immediately) {
        blendStart = snapToGrid(current, earliest, { beats: 4, direction: 'up' });
        length = Math.min(spec.length, Math.max(0, (duration - blendStart) / rate));
    } else if (blendStart < earliest - 1e-3) {
        // Late (the DJ jumped close to the mix or past it): blend over what is left
        const mixOut = blendStart + length * rate;
        const end = mixOut - earliest > MIN_REST_S ? mixOut : Math.max(earliest, musicEnd(current, duration));
        length = Math.min(spec.length, (end - earliest) / rate);
        const onBeat = snapToGrid(current, end - length * rate, { direction: 'up' });
        blendStart = onBeat < end ? onBeat : end - length * rate;
        length = Math.min(length, (end - blendStart) / rate);
    }

    const { preset, automation, introSkip } = reshape(spec, { length });
    return {
        id: `${hash(`${current.uid}|${current.startedAt}|${next.uid}`)}-${hash(JSON.stringify(spec))}${immediately ? '-now' : ''}`,
        fromUid: current.uid,
        startedAt: current.startedAt,
        toUid: next.uid,
        startAt: timeAtPosition(tempo ? { ...line, tempo } : line, blendStart) as number,
        tempo,
        transition: { preset, automation, length, introSkip },
        ...(immediately ? { now: true } : {})
    };
};

/** The armed mix, if it still belongs to what is playing and what comes next. */
export const currentMix = (
    armed: ArmedMix | null | undefined,
    current: RoomVideoState | null,
    next: QueueItem | undefined
): ArmedMix | null =>
    armed && current && !current.paused && next
        && armed.fromUid === current.uid && armed.startedAt === current.startedAt && armed.toUid === next.uid
        ? armed : null;

/** Armed start times this close to the planned one are left alone (ms): players report their position coarsely. */
const SAME_START_MS = 250;
/** From this long before its first step an armed mix is left alone (ms): clients are already getting it. */
const LOCKED_MS = 3000;

/** Whether `plan` still has to be sent to the server. */
export const needsArming = (plan: MixPlan, armed: ArmedMix | null, now: number): boolean => {
    if (armed?.id !== plan.id) return true;
    if (now > (armed.tempoAt ?? armed.startAt) - LOCKED_MS) return false;
    return Math.abs(armed.startAt - plan.startAt) > SAME_START_MS;
};
