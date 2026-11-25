import { clock } from './Clock';
import type { TrackAnalysis } from '../mix/types';

export interface RoomVideoState {
    videoId: string;
    title?: string;
    position: number;   // seconds into the video when `startedAt` was stamped
    startedAt: number;  // server time (ms) when `position` was measured
    paused: boolean;
    uid?: string;           // queue item id this track came from
    deck?: 0 | 1;           // which player deck plays it (mix transitions alternate decks)
    bpm?: number | null;
    key?: string | null;
    analysis?: TrackAnalysis | null;
}

export class SyncManager {
    /** Seconds of allowed drift before a listener force-seeks. */
    public static TOLERANCE = 1.25;

    /** Where the playhead should be right now, in seconds. */
    public static getExpectedTime(videoState: RoomVideoState): number {
        if (videoState.paused) {
            return Math.max(0, videoState.position);
        }
        // startedAt can be in the future for a scheduled mix transition:
        // hold at the cue point until then.
        const elapsed = Math.max(0, (clock.now() - videoState.startedAt) / 1000);
        return Math.max(0, videoState.position + elapsed);
    }

    /** True while a scheduled start (mix transition) hasn't arrived yet. */
    public static isPending(videoState: RoomVideoState): boolean {
        return !videoState.paused && clock.now() < videoState.startedAt;
    }

    /** Signed drift in seconds (positive = local player is ahead). */
    public static getDrift(videoState: RoomVideoState, currentPlayerTime: number): number {
        return currentPlayerTime - this.getExpectedTime(videoState);
    }
}
