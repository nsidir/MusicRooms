import { useEffect, useRef, useState, useCallback } from 'react';
import { SyncManager, RoomVideoState } from './SyncManager';
import { socket } from '../../services/socket';

/**
 * Keeps the local YouTube player in lock-step with the room's video state.
 *
 * - DJ: their player IS the truth. We watch it and broadcast pause / resume /
 *   seek / ended to the server. No drift correction is applied to the DJ.
 * - Listener: the server state is the truth. We correct drift by seeking, and
 *   play/pause is enforced by the player components (prop on native,
 *   imperative calls on web).
 *
 * Note: both YouTube player libs fire onReady once per player *instance*, not
 * per video — changing videoId reuses the instance. So `isReady` is never
 * reset on track change; alignment on track change is handled by the effect
 * keyed on the video state below.
 */
export const useSyncPlayer = (
    videoState: RoomVideoState | null,
    isDJ: boolean,
    roomId: string
) => {
    const playerRef = useRef<any>(null);
    const [isReady, setIsReady] = useState(false);

    // Latest values for use inside intervals/callbacks without re-subscribing
    const stateRef = useRef(videoState);
    stateRef.current = videoState;
    const isDJRef = useRef(isDJ);
    isDJRef.current = isDJ;

    // Set when a player instance becomes ready; the DJ holds off broadcasting
    // seeks right after (their player is still aligning, not being scrubbed).
    const readyAtRef = useRef(0);

    // Listener alignment: jump to the authoritative playhead whenever the
    // track or the stamped position changes.
    useEffect(() => {
        if (!videoState || !isReady || !playerRef.current) return;
        if (isDJ) return; // the DJ's playhead is the source of truth

        const expected = SyncManager.getExpectedTime(videoState);
        playerRef.current.seekTo(expected, true);
    }, [videoState?.videoId, videoState?.position, videoState?.startedAt, isReady, isDJ]);

    // Listener drift-correction loop
    useEffect(() => {
        if (!videoState || !isReady || isDJ) return;

        const interval = setInterval(async () => {
            const state = stateRef.current;
            if (!playerRef.current || !state || state.paused) return;

            try {
                const currentTime = await playerRef.current.getCurrentTime();
                const drift = SyncManager.getDrift(state, currentTime);

                if (Math.abs(drift) > SyncManager.TOLERANCE) {
                    console.log(`[Sync] Drift ${drift.toFixed(2)}s — correcting`);
                    playerRef.current.seekTo(SyncManager.getExpectedTime(state), true);
                }
            } catch (e) {
                // Player mid-load; try again next tick
            }
        }, 1000);

        return () => clearInterval(interval);
    }, [videoState?.videoId, isReady, isDJ]);

    // DJ seek-detection loop: if the DJ scrubs the timeline, the playhead
    // diverges from what the room expects — broadcast the new position.
    useEffect(() => {
        if (!videoState || !isReady || !isDJ) return;

        const interval = setInterval(async () => {
            const state = stateRef.current;
            if (!playerRef.current || !state || state.paused) return;
            // Grace period after (re)mount: the player is still catching up
            if (Date.now() - readyAtRef.current < 3000) return;

            try {
                const currentTime = await playerRef.current.getCurrentTime();
                const drift = SyncManager.getDrift(state, currentTime);

                if (Math.abs(drift) > 2.5) {
                    console.log(`[Sync] DJ seeked (${drift.toFixed(2)}s) — broadcasting`);
                    socket.emit('seek_video', { roomId, position: currentTime });
                }
            } catch (e) {
                // ignore
            }
        }, 1000);

        return () => clearInterval(interval);
    }, [videoState?.videoId, isReady, isDJ, roomId]);

    // Fires once per player instance (initial mount and role-change remounts).
    // Align to the room immediately — this is what puts a freshly-promoted DJ
    // at the right spot instead of 0:00.
    const onReady = useCallback(() => {
        setIsReady(true);
        readyAtRef.current = Date.now();

        const state = stateRef.current;
        if (state && playerRef.current) {
            try {
                playerRef.current.seekTo(SyncManager.getExpectedTime(state), true);
            } catch (e) {
                // ignore
            }
        }
    }, []);

    // Player errors that mean this video will never play (embed blocked by the
    // uploader, deleted/private, bad ID). Transient ones (html5 errors) are not
    // worth skipping over.
    const FATAL_PLAYER_ERRORS = ['embed_not_allowed', 'video_not_found', 'invalid_parameter'];

    // The DJ's player failed on the current video: ask the server to skip it.
    // Only the DJ reports — the server ignores anyone else, and a listener-side
    // failure shouldn't skip the track for the whole room.
    const onPlayerError = useCallback((reason: string) => {
        const room = stateRef.current;
        if (!room || !isDJRef.current) return;
        if (!FATAL_PLAYER_ERRORS.includes(reason)) return;

        console.log(`[Sync] Player error '${reason}' on ${room.videoId} — requesting skip`);
        socket.emit('video_error', { roomId, videoId: room.videoId, reason });
    }, [roomId]);

    // Player state transitions. On the DJ these drive the room.
    const onChangeState = useCallback(async (state: string) => {
        if (!isDJRef.current) return;
        const room = stateRef.current;

        if (state === 'ended') {
            socket.emit('video_ended', { roomId });
            return;
        }

        if (!room) return;

        try {
            if (state === 'paused' && !room.paused) {
                const position = await playerRef.current?.getCurrentTime?.() ?? room.position;
                socket.emit('pause_video', { roomId, position });
            } else if (state === 'playing' && room.paused) {
                const position = await playerRef.current?.getCurrentTime?.() ?? room.position;
                socket.emit('resume_video', { roomId, position });
            }
        } catch (e) {
            // ignore
        }
    }, [roomId]);

    return {
        playerRef,
        onReady,
        onChangeState,
        onPlayerError,
        isReady
    };
};
