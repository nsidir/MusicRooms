import { clock } from './Clock';

export interface RoomVideoState {
    videoId: string;
    startTime: number;
    paused: boolean;
}

export interface PlayerAction {
    type: 'SEEK' | 'PLAY' | 'PAUSE' | 'NONE';
    payload?: any;
}

export class SyncManager {
    private static TOLERANCE = 1.5; // Seconds of allowed drift before forcing seek

    /**
     * Calculates what the player SHOULD be doing right now.
     * @param videoState The authoritative state from the server.
     * @param currentPlayerTime The current reported time from the local player (seconds).
     * @param playerState The current player state (playing/paused/buffering etc).
     */
    public static getAction(
        videoState: RoomVideoState | null,
        currentPlayerTime: number,
        isPlayerPlaying: boolean
    ): PlayerAction {
        if (!videoState) {
            return { type: 'NONE' };
        }

        if (videoState.paused) {
            if (isPlayerPlaying) {
                return { type: 'PAUSE' };
            }
            return { type: 'NONE' };
        }

        // It should be playing
        if (!isPlayerPlaying) {
            return { type: 'PLAY' };
        }

        // Check for drift
        // Expected time = (ServerNow - StartTime) / 1000
        const serverNow = clock.now();
        const expectedTime = Math.max(0, (serverNow - videoState.startTime) / 1000);

        const drift = Math.abs(currentPlayerTime - expectedTime);

        if (drift > this.TOLERANCE) {
            console.log(`[SyncManager] Drift detected: ${drift.toFixed(2)}s. Expected: ${expectedTime.toFixed(2)}, Actual: ${currentPlayerTime.toFixed(2)}`);
            return { type: 'SEEK', payload: expectedTime };
        }

        return { type: 'NONE' };
    }

    public static getExpectedTime(videoState: RoomVideoState): number {
        const serverNow = clock.now();
        return Math.max(0, (serverNow - videoState.startTime) / 1000);
    }
}
