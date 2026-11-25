import { MutableRefObject, useEffect, useRef } from 'react';
import { socket } from '../../services/socket';
import { clock } from '../sync/Clock';
import { RoomVideoState } from '../sync/SyncManager';
import { musicEnd, resolveTransition, snapToGrid } from './resolve';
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

                // The blend ends `outroTrim` seconds before the music does
                // (the analysed end skips trailing silence / fade tails)
                const end = musicEnd(cur, duration);
                let mixOut = Math.min(duration, Math.max(1, end - spec.outroTrim));
                let length = Math.min(spec.length, Math.max(0, mixOut - 1));
                if (spec.beatSync) {
                    // Start the blend on a bar line of the outgoing track
                    const start = snapToGrid(cur, mixOut - length, { beats: 4, direction: 'down' });
                    if (start > 1 && start < mixOut) mixOut = Math.min(duration, start + length);
                }
                let untilStart = mixOut - length - position;

                if (untilStart > SCHEDULE_AHEAD_S) return;
                if (untilStart < 0) {
                    // Past the mix point already (e.g. the DJ scrubbed near the end):
                    // squeeze the blend into what's left.
                    length = Math.max(0, Math.min(length, mixOut - position - 0.5));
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
