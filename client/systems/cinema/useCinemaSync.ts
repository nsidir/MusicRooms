import { RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { socket } from '../../services/socket';
import { SyncManager, RoomVideoState } from '../sync/SyncManager';
import type { CinemaPlayerHandle } from '../../components/cinema/types';
import { followAction, leaderCommand, LEADER_STALL_MS, PlayerEvent } from './sync';

// Player events within this window after we drove the player ourselves are
// our own doing, not the DJ touching the controls
const SUPPRESS_MS = 800;

/**
 * Keeps a cinema player in lock-step with the room — the same model as the
 * music decks (see useSyncPlayer):
 *
 * - DJ: their player is the truth. Play / pause / scrub on its controls are
 *   broadcast as resume_video / pause_video / seek_video. If their player
 *   stalls to buffer, the room is paused for everyone and resumed when it
 *   plays again, so nobody runs ahead of the DJ.
 * - Everyone else follows the room's timestamped playhead: play/pause is
 *   enforced, small drift is absorbed by a slight playback-rate nudge, large
 *   drift by a seek (never while buffering — torrent seeks are slow).
 */
export const useCinemaSync = (
    video: RoomVideoState,
    isDJ: boolean,
    roomId: string,
    playerRef: RefObject<CinemaPlayerHandle | null>
) => {
    // Keyed by stream, so a new stream starts out "not ready" / "not stalled"
    const [readyFor, setReadyFor] = useState<string | null>(null);
    const [stalledFor, setStalledFor] = useState<string | null>(null);
    const [needsTap, setNeedsTap] = useState(false);
    const ready = readyFor === video.videoId;
    const stalled = stalledFor === video.videoId;

    const stateRef = useRef(video);
    const isDJRef = useRef(isDJ);
    useEffect(() => {
        stateRef.current = video;
        isDJRef.current = isDJ;
    });

    const suppressUntil = useRef(0);
    const stallTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const cancelStallTimer = () => {
        if (stallTimer.current) clearTimeout(stallTimer.current);
        stallTimer.current = null;
    };

    /** Put the player where the room is (position + play/pause). */
    const align = useCallback(async () => {
        const player = playerRef.current;
        const state = stateRef.current;
        if (!player || !state) return;

        suppressUntil.current = Date.now() + SUPPRESS_MS;
        const expected = SyncManager.getExpectedTime(state);
        if (Math.abs(player.currentTime() - expected) > 0.5) player.seekTo(expected);
        player.setRate(1);

        if (state.paused) {
            player.pause();
            setNeedsTap(false);
        } else {
            const ok = await player.play();
            setNeedsTap(!ok);
        }
        suppressUntil.current = Date.now() + SUPPRESS_MS;
    }, [playerRef]);

    // A pending stall check belongs to the stream it was started for
    useEffect(() => cancelStallTimer, [video.videoId]);

    // Followers: re-align whenever the room's timeline changes. The DJ only
    // aligns once per stream (their player then leads).
    useEffect(() => {
        if (!ready || isDJ) return;
        align();
    }, [ready, isDJ, video.videoId, video.position, video.startedAt, video.paused, align]);

    useEffect(() => {
        if (ready && isDJ) align();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ready, video.videoId]);

    // Followers: drift correction once per second
    useEffect(() => {
        if (!ready || isDJ) return;
        const id = setInterval(() => {
            const player = playerRef.current;
            const state = stateRef.current;
            if (!player || !state || state.paused || SyncManager.isPending(state)) return;
            if (player.isPaused()) return; // autoplay blocked; waiting for a tap

            const action = followAction(player.currentTime(), SyncManager.getExpectedTime(state), player.isBuffering());
            if (action.kind === 'seek') {
                console.log(`[Cinema] Drift ${(player.currentTime() - action.to).toFixed(1)}s — seeking`);
                player.seekTo(action.to);
            }
            player.setRate(action.rate);
        }, 1000);
        return () => clearInterval(id);
    }, [ready, isDJ, playerRef]);

    const onReady = useCallback(() => setReadyFor(stateRef.current.videoId), []);

    const onEvent = useCallback((event: PlayerEvent) => {
        const player = playerRef.current;
        const state = stateRef.current;
        if (!player || !state) return;

        if (!isDJRef.current) {
            // Followers have no controls; a pause we didn't ask for while the
            // room plays (e.g. the OS paused us) gets a "tap to rejoin"
            if (event === 'paused' && !state.paused && Date.now() > suppressUntil.current) setNeedsTap(true);
            if (event === 'playing') setNeedsTap(false);
            return;
        }

        // --- DJ ---
        if (event === 'waiting') {
            if (!state.paused && !stallTimer.current) {
                stallTimer.current = setTimeout(() => {
                    stallTimer.current = null;
                    const p = playerRef.current;
                    const s = stateRef.current;
                    if (p && s && !s.paused && p.isBuffering()) {
                        setStalledFor(s.videoId);
                        socket.emit('pause_video', { roomId, position: p.currentTime() });
                    }
                }, LEADER_STALL_MS);
            }
            return;
        }
        if (event === 'playing' || event === 'canplay') {
            cancelStallTimer();
            if (event === 'playing') setStalledFor(null);
        }

        if (Date.now() < suppressUntil.current && event !== 'ended') return;

        const command = leaderCommand(event, player.currentTime(), state.paused, SyncManager.getExpectedTime(state));
        if (!command) return;
        if (command.kind === 'ended') socket.emit('video_ended', { roomId, videoId: state.videoId });
        else socket.emit(`${command.kind}_video`, { roomId, position: command.position }); // resume_video / pause_video / seek_video
    }, [roomId, playerRef]);

    /** A tap after autoplay was blocked: play with sound, aligned to the room. */
    const tapToJoin = useCallback(() => {
        setNeedsTap(false);
        align();
    }, [align]);

    return { ready, needsTap, stalled, onReady, onEvent, tapToJoin };
};
