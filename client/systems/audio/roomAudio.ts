/**
 * The app's room audio engine instance (real clock, context, buffers, socket)
 * and the React hooks around it.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { socket } from '../../services/socket';
import { clock } from '../sync/Clock';
import { RoomVideoState } from '../sync/SyncManager';
import { QueueItem, RoomTransition } from '../mix/types';
import { loadTrackBuffer, onTrackBufferSettled, peekTrackBuffer, trackBufferFailed } from './buffers';
import { getAudioContext, onAudioContextStateChange, resumeAudioContext } from './context';
import { EngineSnapshot, RoomAudioEngine } from './engine';
import { listenerLevel, subscribeListenerVolume } from './listenerVolume';

export const roomAudio = new RoomAudioEngine({
    getContext: getAudioContext,
    now: () => clock.now(),
    peekBuffer: peekTrackBuffer,
    loadBuffer: loadTrackBuffer,
    resume: () => { void resumeAudioContext(); },
    onTrackEnded: (roomId, videoId) => {
        console.log(`[Audio] ${videoId} ended — requesting next`);
        socket.emit('video_ended', { roomId, videoId });
    }
});

// The listener's own volume applies to the engine's output too
roomAudio.setListenerVolume(listenerLevel());
subscribeListenerVolume(() => roomAudio.setListenerVolume(listenerLevel()));

// Context started / suspended → refresh "Tap to listen"
onAudioContextStateChange(() => roomAudio.reconcile(false));

const SERVER_SNAPSHOT: EngineSnapshot = { active: [false, false], needsUnlock: false, duck: 1 };

/** Engine state for rendering (which decks it plays, unlock needed, preview duck). */
export const useRoomAudioSnapshot = (): EngineSnapshot =>
    useSyncExternalStore(roomAudio.subscribe, roomAudio.getSnapshot, () => SERVER_SNAPSHOT);

interface Params {
    roomId: string;
    currentVideo: RoomVideoState;
    transition: RoomTransition | null;
    queue: QueueItem[];
    isDJ: boolean;
    /** Play through the engine (see mode.ts shouldUseEngine). */
    enabled: boolean;
}

/** Drive the engine from the room state (mounted by DeckStage). */
export const useRoomAudio = ({ roomId, currentVideo, transition, queue, isDJ, enabled }: Params): EngineSnapshot => {
    const nextId = queue[0]?.videoId;
    useEffect(() => {
        roomAudio.update({
            roomId,
            currentVideo,
            transition,
            upcoming: nextId ? [nextId] : [],
            isDJ,
            enabled
        });
    }, [roomId, currentVideo, transition, nextId, isDJ, enabled]);

    useEffect(() => () => roomAudio.clear(), []);

    return useRoomAudioSnapshot();
};

/** This track's server audio failed to load recently (re-checked whenever a load settles). */
export const useTrackAudioFailed = (videoId: string): boolean =>
    useSyncExternalStore(onTrackBufferSettled, () => trackBufferFailed(videoId), () => false);

/** "Tap to listen": resume the context from the press. */
export const unlockRoomAudio = () => resumeAudioContext().then(() => roomAudio.reconcile(true));
