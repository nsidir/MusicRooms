import { useEffect, useRef, useState, useCallback, MutableRefObject } from 'react';
import { SyncManager, RoomVideoState } from './SyncManager';
import { clock } from './Clock';
import { socket } from '../../services/socket';

/**
 * What a player deck is doing right now (see DeckStage):
 * - current:  playing the room's current track
 * - outgoing: still playing the previous track while a mix transition blends out
 * - preload:  paused on the next queued track, warmed up for a gapless start
 * - idle:     holds whatever it last played, paused and silent
 */
export type DeckRole = 'current' | 'outgoing' | 'preload' | 'idle';

export interface SyncOptions {
    role?: DeckRole;
    /** The current track was started by a scheduled mix transition. */
    scheduled?: boolean;
    /** Use this ref for the player facade instead of an internal one. */
    playerRef?: MutableRefObject<any>;
    /**
     * Never drive the room from this player, even on the DJ's current deck:
     * the audio engine plays the track and this player is just a muted visual.
     * No pause / resume / seek / ended / video_error is emitted.
     */
    followerOnly?: boolean;
    /**
     * The player's controls are covered (audio-only rooms): the DJ's current
     * deck follows the room like a listener's, but still reports the track
     * ending or failing.
     */
    covered?: boolean;
}

// After a scheduled (mixed-in) start the DJ's deck follows the room clock for
// a few seconds instead of driving it — it is still spinning up.
const SCHEDULED_GUARD_MS = 3000;
// YouTube playback rates are coarse; follow tempo ramps in steps of this
const RATE_STEP = 0.05;

/**
 * Keeps a YouTube player in lock-step with the room's video state.
 *
 * - DJ, current deck: their player IS the truth. We watch it and broadcast
 *   pause / resume / seek / ended to the server. No drift correction.
 * - Listener (or any outgoing deck): the server state is the truth. We correct
 *   drift by seeking; play/pause is enforced by the player components (prop
 *   on native, imperative calls on web).
 * - Preload / idle decks: left alone, nothing is broadcast.
 * - `followerOnly` (the audio engine plays this track): the DJ's current deck
 *   follows like a listener's and broadcasts nothing.
 * - `covered` (nobody can touch the player): the DJ's current deck follows
 *   too, and only broadcasts ended / video_error.
 *
 * Note: both YouTube player libs fire onReady once per player *instance*, not
 * per video — changing videoId reuses the instance. So `isReady` is never
 * reset on track change; alignment on track change is handled by the effect
 * keyed on the video state below.
 */
export const useSyncPlayer = (
    videoState: RoomVideoState | null,
    isDJ: boolean,
    roomId: string,
    options: SyncOptions = {}
) => {
    const { role = 'current', scheduled = false, followerOnly = false, covered = false } = options;
    const internalRef = useRef<any>(null);
    const playerRef = options.playerRef ?? internalRef;
    const [isReady, setIsReady] = useState(false);

    // Latest values for use inside intervals/callbacks without re-subscribing.
    // Declared before the other effects so they see this render's values.
    const stateRef = useRef(videoState);
    const isDJRef = useRef(isDJ);
    const roleRef = useRef(role);
    const scheduledRef = useRef(scheduled);
    const followerOnlyRef = useRef(followerOnly);
    const coveredRef = useRef(covered);
    useEffect(() => {
        stateRef.current = videoState;
        isDJRef.current = isDJ;
        roleRef.current = role;
        scheduledRef.current = scheduled;
        followerOnlyRef.current = followerOnly;
        coveredRef.current = covered;
    });

    // Playback rate last asked of the player (tempo ramps; see followRate)
    const rateRef = useRef(1);

    // Set when a player instance becomes ready; the DJ holds off broadcasting
    // seeks right after (their player is still aligning, not being scrubbed).
    const readyAtRef = useRef(0);

    /** This deck should match the room clock (seek to correct drift). */
    const isFollowing = useCallback((): boolean => {
        const state = stateRef.current;
        if (!state) return false;
        if (roleRef.current === 'outgoing') return true;
        if (roleRef.current !== 'current') return false;
        if (!isDJRef.current || followerOnlyRef.current || coveredRef.current) return true;
        return scheduledRef.current && clock.now() < state.startedAt + SCHEDULED_GUARD_MS;
    }, []);

    /** This deck is the DJ's live player and drives the room. */
    const isLeading = useCallback((): boolean =>
        roleRef.current === 'current' && isDJRef.current && !isFollowing(), [isFollowing]);

    // Alignment: jump to the authoritative playhead whenever the track or the
    // stamped position changes.
    useEffect(() => {
        if (!videoState || !isReady || !playerRef.current) return;
        if (!isFollowing()) return; // the DJ's playhead is the source of truth
        // A deck that just became "outgoing" is already on the right timeline;
        // a forced seek here would be an audible hiccup. The drift loop covers it.
        if (role === 'outgoing') return;

        const expected = SyncManager.getExpectedTime(videoState);
        playerRef.current.seekTo(expected, true);
    }, [videoState?.videoId, videoState?.position, videoState?.startedAt, isReady, isDJ, role, scheduled, followerOnly, covered]);

    // Once per second: followers correct drift, the leading DJ deck detects
    // scrubbing and broadcasts the new position.
    useEffect(() => {
        if (!videoState || !isReady) return;
        if (role === 'preload' || role === 'idle') return;

        const interval = setInterval(async () => {
            const state = stateRef.current;
            if (!playerRef.current || !state || state.paused || SyncManager.isPending(state)) return;
            // Native embeds: not while a seek buffers, an ad shows, or the player
            // isn't playing (a drift seek then only restarts the buffering)
            if (playerRef.current.isSteady && !playerRef.current.isSteady()) return;

            try {
                if (isFollowing()) {
                    // A tempo ramp: run the player at (about) the room's rate so it
                    // doesn't keep drifting. Quantised so YouTube is asked rarely.
                    const rate = Math.round(SyncManager.getRate(state) / RATE_STEP) * RATE_STEP;
                    if (Math.abs(rate - rateRef.current) > 1e-6 && playerRef.current.setPlaybackRate) {
                        playerRef.current.setPlaybackRate(rate);
                        rateRef.current = rate;
                    }
                    const currentTime = await playerRef.current.getCurrentTime();
                    const drift = SyncManager.getDrift(state, currentTime);
                    if (Math.abs(drift) > SyncManager.TOLERANCE) {
                        console.log(`[Sync] Drift ${drift.toFixed(2)}s — correcting`);
                        playerRef.current.seekTo(SyncManager.getExpectedTime(state), true);
                    }
                } else if (isLeading()) {
                    // Grace period after (re)mount: the player is still catching up
                    if (Date.now() - readyAtRef.current < 3000) return;
                    const currentTime = await playerRef.current.getCurrentTime();
                    const drift = SyncManager.getDrift(state, currentTime);
                    if (Math.abs(drift) > 2.5) {
                        console.log(`[Sync] DJ seeked (${drift.toFixed(2)}s) — broadcasting`);
                        socket.emit('seek_video', { roomId, position: currentTime });
                    }
                }
            } catch (e) {
                // Player mid-load; try again next tick
            }
        }, 1000);

        return () => clearInterval(interval);
    }, [videoState?.videoId, isReady, isDJ, role, roomId, followerOnly, covered]);

    // Fires once per player instance (initial mount and role-change remounts).
    // Align to the room immediately — this is what puts a freshly-promoted DJ
    // at the right spot instead of 0:00.
    const onReady = useCallback(() => {
        setIsReady(true);
        readyAtRef.current = Date.now();

        const state = stateRef.current;
        if (roleRef.current !== 'current' && roleRef.current !== 'outgoing') return;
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
        if (!room || !isDJRef.current || roleRef.current !== 'current' || followerOnlyRef.current) return;
        if (!FATAL_PLAYER_ERRORS.includes(reason)) return;

        console.log(`[Sync] Player error '${reason}' on ${room.videoId} — requesting skip`);
        socket.emit('video_error', { roomId, videoId: room.videoId, reason });
    }, [roomId]);

    // Player state transitions. On the DJ's current deck these drive the room.
    const onChangeState = useCallback(async (state: string) => {
        if (!isDJRef.current || roleRef.current !== 'current' || followerOnlyRef.current) return;
        const room = stateRef.current;

        if (state === 'ended') {
            socket.emit('video_ended', { roomId, videoId: room?.videoId });
            return;
        }

        // Pauses/plays while a mixed-in track spins up are our own doing
        if (!room || !isLeading() || SyncManager.isPending(room)) return;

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
    }, [roomId, isLeading]);

    return {
        playerRef,
        onReady,
        onChangeState,
        onPlayerError,
        isReady
    };
};
