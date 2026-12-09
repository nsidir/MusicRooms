/**
 * What each of the two audio decks should be doing for a given room state.
 * Mirrors DeckStage's roles (current / outgoing) so the engine and the YouTube
 * players agree on which deck plays which track. Pure.
 */
import type { Automation } from '../mix/automation';
import type { RoomTransition } from '../mix/types';
import type { RoomVideoState } from '../sync/SyncManager';
import { TempoRamp, timelinePosition, timelineRate } from '../sync/tempo';

export interface DeckBlend {
    /** Which side of the automation this deck plays. */
    side: 'out' | 'in';
    startAt: number; // server ms
    length: number;  // s
    automation: Automation;
    /** Outgoing track tempo as heard during the blend, tempo ramp included (echo timing). */
    bpm: number | null;
}

export interface DeckPlan {
    videoId: string;
    uid?: string;
    /** Room timeline: buffer position `position` at server time `startedAt`. */
    position: number;
    startedAt: number;
    paused: boolean;
    /** Beat-matching tempo ramp on this timeline (null = normal speed). */
    tempo: TempoRamp | null;
    role: 'current' | 'outgoing';
    /** Server ms at which this deck stops (outgoing deck: end of the blend). */
    stopAt: number | null;
    blend: DeckBlend | null;
}

/** The transition that belongs to `currentVideo`, if it's still blending at `now`. */
export const activeTransition = (
    currentVideo: RoomVideoState | null,
    transition: RoomTransition | null | undefined,
    now: number
): RoomTransition | null => {
    if (!currentVideo || !transition) return null;
    if (transition.toUid !== currentVideo.uid) return null;
    return now < transition.endsAt ? transition : null;
};

const bpmOf = (v: RoomVideoState): number | null => v.bpm || v.analysis?.bpm || null;

/** Tempo of the outgoing track when the blend starts (its ramp has usually finished by then). */
const blendBpm = (t: RoomTransition): number | null => {
    const bpm = bpmOf(t.from);
    return bpm ? bpm * timelineRate(t.from, t.startAt) : null;
};

/** Plans for deck 0 and deck 1 (null = deck silent). */
export const planDecks = (
    currentVideo: RoomVideoState | null,
    transition: RoomTransition | null | undefined,
    now: number
): [DeckPlan | null, DeckPlan | null] => {
    const plans: [DeckPlan | null, DeckPlan | null] = [null, null];
    if (!currentVideo) return plans;

    const cur = currentVideo.deck ?? 0;
    const other = cur === 0 ? 1 : 0;
    const t = activeTransition(currentVideo, transition, now);
    const blend = (side: 'out' | 'in'): DeckBlend | null => t && {
        side,
        startAt: t.startAt,
        length: Math.max(0, t.spec.length || 0),
        automation: t.spec.automation,
        bpm: blendBpm(t)
    };

    plans[cur] = {
        videoId: currentVideo.videoId,
        uid: currentVideo.uid,
        position: currentVideo.position,
        startedAt: currentVideo.startedAt,
        paused: currentVideo.paused,
        tempo: currentVideo.tempo ?? null,
        role: 'current',
        stopAt: null,
        blend: blend('in')
    };

    if (t) {
        plans[other] = {
            videoId: t.from.videoId,
            uid: t.from.uid,
            position: t.from.position,
            startedAt: t.from.startedAt,
            paused: t.from.paused,
            tempo: t.from.tempo ?? null,
            role: 'outgoing',
            stopAt: t.endsAt,
            blend: blend('out')
        };
    }
    return plans;
};

/** Expected buffer position of a plan at server time `now` (same rule as SyncManager). */
export const expectedPosition = (
    plan: Pick<DeckPlan, 'position' | 'startedAt' | 'paused'> & { tempo?: TempoRamp | null },
    now: number
): number => timelinePosition(plan, now);

/** Identity of a deck's automation: re-applied only when this changes. */
export const automationKey = (plan: DeckPlan | null): string => {
    if (!plan?.blend) return 'flat';
    const b = plan.blend;
    return `${b.side}:${b.startAt}:${b.length}:${plan.uid ?? plan.videoId}`;
};
