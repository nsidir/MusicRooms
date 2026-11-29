import { clock } from './Clock';
import type { TrackAnalysis } from '../mix/types';
import { TempoRamp, timelinePosition, timelineRate } from './tempo';
import type { CinemaInfo } from '../../services/cinema';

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
    /** Beat-matching tempo ramp ahead of a mix (see tempo.ts); absent = normal speed. */
    tempo?: TempoRamp | null;
    /** 'cinema' = a torrent stream on screen (Cinema mode); absent = a YouTube track. */
    kind?: 'cinema';
    cinema?: CinemaInfo;
}

export class SyncManager {
    /** Seconds of allowed drift before a listener force-seeks. */
    public static TOLERANCE = 1.25;

    /** Where the playhead should be right now, in seconds. */
    public static getExpectedTime(videoState: RoomVideoState): number {
        // startedAt can be in the future for a scheduled mix transition:
        // hold at the cue point until then. A tempo ramp speeds the clock up.
        return timelinePosition(videoState, clock.now());
    }

    /** Playback rate the room expects right now (1 unless a tempo ramp is on). */
    public static getRate(videoState: RoomVideoState): number {
        return timelineRate(videoState, clock.now());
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
