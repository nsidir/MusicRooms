import { clock } from './Clock';

export interface RoomVideoState {
    videoId: string;
    title?: string;
    position: number;   // seconds into the video when `startedAt` was stamped
    startedAt: number;  // server time (ms) when `position` was measured
    paused: boolean;
}

export class SyncManager {
    /** Seconds of allowed drift before a listener force-seeks. */
    public static TOLERANCE = 1.25;

    /** Where the playhead should be right now, in seconds. */
    public static getExpectedTime(videoState: RoomVideoState): number {
        if (videoState.paused) {
            return Math.max(0, videoState.position);
        }
        const elapsed = (clock.now() - videoState.startedAt) / 1000;
        return Math.max(0, videoState.position + elapsed);
    }

    /** Signed drift in seconds (positive = local player is ahead). */
    public static getDrift(videoState: RoomVideoState, currentPlayerTime: number): number {
        return currentPlayerTime - this.getExpectedTime(videoState);
    }
}
