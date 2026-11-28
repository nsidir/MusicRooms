import { MutableRefObject, useEffect, useRef } from 'react';
import { socket } from '../../services/socket';
import { clock } from '../sync/Clock';
import { RoomVideoState } from '../sync/SyncManager';
import { timeAtPosition } from '../sync/tempo';
import { planMixOut, rampDuration, resolveTransition } from './resolve';
import { MixSettings, QueueItem } from './types';

interface Params {
    isDJ: boolean;
    roomId: string;
    currentVideo: RoomVideoState | null;
    transitionActive: boolean;
    queue: QueueItem[];
    mixSettings: MixSettings;
    deckRefs: MutableRefObject<any>[];
    /**
     * Duration / position of the current track from the audio engine, or null
     * when the engine isn't playing it (then the YouTube deck is asked).
     */
    engineTiming?: () => { duration: number; position: number } | null;
}

const POLL_MS = 250;
/** Ask the server this far ahead of the mix point so every client gets the schedule in time. */
const SCHEDULE_AHEAD_S = 2;
/** Shortest track we'll try to mix out of. */
const MIN_TRACK_S = 10;
/** A late tempo ramp starts this far ahead (the server needs ≥ 0.4 s to reach every client). */
const RAMP_LEAD_S = 0.6;
/** Squeezing a late ramp below this would be a pitch jump rather than a ramp: skip matching instead. */
const MIN_RAMP_S = 1;
/** Give up waiting for a requested ramp to show up in the room state after this long. */
const RAMP_REPLY_MS = 3000;

/**
 * DJ only: watches the current deck and, when the mix point of the next
 * transition approaches, asks the server to schedule it.
 *
 * Only the DJ's client knows the track duration (from its player, or the
 * decoded audio when the audio engine plays the track), which is
 * why the trigger lives here rather than on the server. If the request is
 * rejected or never sent (mode off), playback falls back to the normal
 * "next track when this one ends".
 */
export const useAutoTransition = ({ isDJ, roomId, currentVideo, transitionActive, queue, mixSettings, deckRefs, engineTiming }: Params) => {
    const latest = useRef({ currentVideo, transitionActive, queue, mixSettings, engineTiming });
    useEffect(() => {
        latest.current = { currentVideo, transitionActive, queue, mixSettings, engineTiming };
    });

    // uid of the track we've already requested a mix out of
    const requestedFor = useRef<string | null>(null);
    // Tempo ramp bookkeeping for one timeline of the current track (uid + startedAt:
    // a pause / seek drops the ramp server-side, and planning starts over)
    const ramp = useRef<{ key: string; state: 'requested' | 'skipped'; at: number } | null>(null);

    useEffect(() => {
        if (!isDJ) return;

        let busy = false;
        const interval = setInterval(async () => {
            const { currentVideo: cur, transitionActive: active, queue: q, mixSettings: settings } = latest.current;
            if (busy || !cur || cur.paused || active || q.length === 0) return;
            if (!cur.uid || requestedFor.current === cur.uid) return;

            const spec = resolveTransition(settings, cur, q[0]);
            if (!spec) return;

            const fromEngine = latest.current.engineTiming?.() ?? null;
            const player = deckRefs[cur.deck ?? 0]?.current;
            if (!fromEngine && (!player?.getDuration || !player?.getCurrentTime)) return;

            busy = true;
            try {
                const [duration, position] = fromEngine
                    ? [fromEngine.duration, fromEngine.position]
                    : await Promise.all([player.getDuration(), player.getCurrentTime()]);
                if (!duration || duration < MIN_TRACK_S) return;

                // Beat-matching: the outgoing track ramps to the incoming tempo before
                // the blend. Only through the audio engine (YouTube can't ramp smoothly).
                const timelineKey = `${cur.uid}:${cur.startedAt}`;
                if (ramp.current && ramp.current.key !== timelineKey) ramp.current = null;
                const r = ramp.current;
                const replyOverdue = r?.state === 'requested' && Date.now() - r.at > RAMP_REPLY_MS;
                // The tempo the outgoing track will blend at
                const rate = cur.tempo
                    ? cur.tempo.rate
                    : spec.tempo && fromEngine && r?.state !== 'skipped' && !replyOverdue ? spec.tempo.rate : 1;
                if (!cur.tempo && r?.state === 'requested' && !replyOverdue) return; // reply on its way

                // The blend ends `outroTrim` seconds before the music does
                // (the analysed end skips trailing silence / fade tails)
                const plan = planMixOut(cur, duration, spec, rate);
                let length = plan.length;

                if (plan.ramp && !cur.tempo) {
                    let untilRamp = plan.ramp.start - position;
                    if (untilRamp > SCHEDULE_AHEAD_S) return;
                    // Late (scrubbed close to the mix, or a short track): squeeze the ramp
                    const from = Math.max(plan.ramp.start, position + Math.max(0, untilRamp, RAMP_LEAD_S));
                    const seconds = rampDuration(plan.ramp.end - from, plan.ramp.rate);
                    if (seconds < MIN_RAMP_S) {
                        ramp.current = { key: timelineKey, state: 'skipped', at: Date.now() };
                        return; // re-plan at normal speed next tick
                    }
                    untilRamp = from - position;
                    ramp.current = { key: timelineKey, state: 'requested', at: Date.now() };
                    socket.emit('set_tempo', {
                        roomId,
                        uid: cur.uid,
                        at: clock.now() + untilRamp * 1000,
                        length: seconds,
                        rate: plan.ramp.rate
                    });
                    return;
                }

                // Time to the blend on the room clock (a ramp makes the track arrive sooner)
                const blendAt = timeAtPosition(cur, plan.blendStart);
                let untilStart = cur.tempo && blendAt !== null
                    ? (blendAt - clock.now()) / 1000
                    : plan.blendStart - position;

                if (untilStart > SCHEDULE_AHEAD_S) return;
                if (untilStart < 0) {
                    // Past the mix point already (e.g. the DJ scrubbed near the end):
                    // squeeze the blend into what's left.
                    length = Math.max(0, Math.min(length, (plan.mixOut - position - 0.5) / rate));
                    untilStart = 0;
                }

                requestedFor.current = cur.uid;
                socket.emit('start_transition', {
                    roomId,
                    fromVideoId: cur.videoId,
                    startAt: clock.now() + untilStart * 1000,
                    transition: { preset: spec.preset, automation: spec.automation, length, introSkip: spec.introSkip }
                });
            } catch (e) {
                // player mid-load; retry next tick
            } finally {
                busy = false;
            }
        }, POLL_MS);

        return () => clearInterval(interval);
    }, [isDJ, roomId, deckRefs]);
};
