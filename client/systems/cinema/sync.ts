/**
 * Cinema sync decisions, kept pure so they can be unit-tested.
 *
 * Films stream from a torrent, so seeking is expensive (it can stall the
 * player for seconds while new pieces arrive). Followers therefore correct
 * small drift by nudging the playback rate and only hard-seek when far off,
 * and never while their own player is buffering.
 */

/** Beyond this many seconds of drift a follower seeks. */
export const SEEK_THRESHOLD = 3;
/** Within this many seconds a follower plays at normal speed. */
export const NUDGE_THRESHOLD = 0.35;
/** Playback-rate offset used to catch up / fall back smoothly. */
export const NUDGE_RATE = 0.06;
/** The DJ's player stalled this long while the room plays → pause the room. */
export const LEADER_STALL_MS = 1500;
/** A DJ seek further than this from the room's playhead is broadcast. */
export const LEADER_SEEK_THRESHOLD = 1.5;

export type FollowAction =
    | { kind: 'none'; rate: 1 }
    | { kind: 'nudge'; rate: number }
    | { kind: 'seek'; to: number; rate: 1 };

/**
 * What a follower should do, given its player time and the room's expected
 * playhead (both in seconds). `drift > 0` means the local player is ahead.
 */
export const followAction = (playerTime: number, expected: number, buffering: boolean): FollowAction => {
    if (buffering) return { kind: 'none', rate: 1 };
    const drift = playerTime - expected;
    if (Math.abs(drift) > SEEK_THRESHOLD) return { kind: 'seek', to: Math.max(0, expected), rate: 1 };
    if (Math.abs(drift) > NUDGE_THRESHOLD) return { kind: 'nudge', rate: drift > 0 ? 1 - NUDGE_RATE : 1 + NUDGE_RATE };
    return { kind: 'none', rate: 1 };
};

export type PlayerEvent = 'playing' | 'paused' | 'seeked' | 'waiting' | 'canplay' | 'ended' | 'error';

export type LeaderCommand =
    | { kind: 'resume'; position: number }
    | { kind: 'pause'; position: number }
    | { kind: 'seek'; position: number }
    | { kind: 'ended' }
    | null;

/**
 * Which room command a DJ player event means. `roomPaused` / `expected`
 * describe the room right now; `playerTime` is the DJ player's position.
 * Buffering stalls are handled separately (see LEADER_STALL_MS).
 */
export const leaderCommand = (
    event: PlayerEvent,
    playerTime: number,
    roomPaused: boolean,
    expected: number
): LeaderCommand => {
    switch (event) {
        case 'playing':
            return roomPaused ? { kind: 'resume', position: playerTime } : null;
        case 'paused':
            return roomPaused ? null : { kind: 'pause', position: playerTime };
        case 'seeked':
            return Math.abs(playerTime - expected) > LEADER_SEEK_THRESHOLD ? { kind: 'seek', position: playerTime } : null;
        case 'ended':
            return { kind: 'ended' };
        default:
            return null;
    }
};
