import { MutableRefObject, useEffect, useRef } from 'react';
import { socket } from '../../services/socket';
import { clock } from '../sync/Clock';
import { RoomVideoState } from '../sync/SyncManager';
import { currentMix, MixPlan, needsArming, planMix } from './planMix';
import { resolveTransition } from './resolve';
import { ArmedMix, MixSettings, QueueItem, RoomTransition } from './types';

interface Params {
    isDJ: boolean;
    roomId: string;
    currentVideo: RoomVideoState | null;
    transition: RoomTransition | null;
    queue: QueueItem[];
    mixSettings: MixSettings;
    /** The mix the server has armed (room_state). */
    armed: ArmedMix | null | undefined;
    deckRefs: MutableRefObject<any>[];
    /**
     * Duration of the current track from the audio engine, or null when the
     * engine isn't playing it (then the YouTube deck is asked).
     */
    engineTiming: () => { duration: number } | null;
}

const POLL_MS = 500;
/** An armed mix is asked for again when it hasn't shown up in the room state after this long. */
const REPLY_MS = 2000;
/** A mix needs the blend before it to be over this long before it starts: the server puts it on screen early. */
const AFTER_BLEND_MS = 2500;

/** What the DJ can do about the next mix. */
export interface MixControls {
    /** Start it at the next bar line. */
    now(): void;
    /** Back to where it was planned. */
    cancel(): void;
}

/**
 * DJ only: keeps the mix into the next track armed on the server, and up to
 * date with whatever the DJ changes (transition, queue, seeking). Only a
 * client knows how long a track is, which is why the planning lives here.
 *
 * Without a plan (mode off, no room left) playback falls back to the normal
 * "next track when this one ends".
 */
export const useAutoTransition = (params: Params): MixControls => {
    const { isDJ, roomId, deckRefs } = params;
    const latest = useRef(params);
    useEffect(() => { latest.current = params; });

    const sent = useRef<{ plan: MixPlan; at: number } | null>(null);
    /** The handoff "Mix now" was asked for; anything the DJ changes about it voids that. */
    const nowFor = useRef<string | null>(null);
    const busy = useRef(false);

    const handoff = (): string | null => {
        const { currentVideo: cur, queue } = latest.current;
        return cur && queue.length ? `${cur.uid}|${cur.startedAt}|${queue[0].uid}` : null;
    };

    const plan = async (immediately: boolean): Promise<MixPlan | null> => {
        const { currentVideo: cur, transition, queue, mixSettings, engineTiming } = latest.current;
        if (!cur || !queue.length || !resolveTransition(mixSettings, cur, queue[0])) return null;
        const blend = transition?.toUid === cur.uid ? transition : null;
        const base = {
            current: cur, next: queue[0], settings: mixSettings, immediately,
            notBefore: blend ? blend.endsAt + AFTER_BLEND_MS : 0
        };
        const engine = engineTiming();
        if (engine) return planMix({ ...base, duration: engine.duration, now: clock.now() });

        const player = deckRefs[cur.deck ?? 0]?.current;
        const [duration, playerPosition] = await Promise.all([player?.getDuration?.(), player?.getCurrentTime?.()]);
        if (!duration || clock.now() < cur.startedAt) return null;
        return planMix({ ...base, duration, playerPosition: playerPosition ?? 0, now: clock.now() });
    };

    /** Arm the mix as it should be by now, unless it is already. */
    const update = async () => {
        const { isDJ: dj, currentVideo: cur, queue, mixSettings, armed } = latest.current;
        if (!dj || busy.current || !cur?.uid || cur.paused) return;
        const mix = currentMix(armed, cur, queue[0]);
        if (mix?.now) return; // runs its course
        if (mix && !resolveTransition(mixSettings, cur, queue[0])) {
            socket.emit('plan_mix', { roomId, plan: null });
            return;
        }
        busy.current = true;
        try {
            const next = await plan(nowFor.current !== null && nowFor.current === handoff());
            if (!next || !needsArming(next, mix, clock.now())) return;
            const last = sent.current;
            if (last?.plan.id === next.id && Date.now() - last.at < REPLY_MS) return;
            sent.current = { plan: next, at: Date.now() };
            socket.emit('plan_mix', { roomId, plan: next });
        } catch {
            // player mid-load; retry next tick
        } finally {
            busy.current = false;
        }
    };

    useEffect(() => {
        if (!isDJ) return;
        const interval = setInterval(update, POLL_MS);
        return () => clearInterval(interval);
        // `update` reads everything through refs
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isDJ, roomId, deckRefs]);

    return {
        now: () => {
            nowFor.current = handoff();
            update();
        },
        cancel: () => {
            nowFor.current = null;
            sent.current = null;
            socket.emit('plan_mix', { roomId, plan: null });
        }
    };
};
