import { useEffect, useRef, useState, useCallback } from 'react';
import { YoutubeIframeRef } from 'react-native-youtube-iframe';
import { SyncManager, RoomVideoState } from './SyncManager';
import { socket } from '../../services/socket';

export const useSyncPlayer = (
    roomState: RoomVideoState | null,
    isDJ: boolean,
    roomId: string
) => {
    const playerRef = useRef<YoutubeIframeRef>(null);
    const [isReady, setIsReady] = useState(false);

    // Track interval ID to clear on unmount
    const syncIntervalRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // Initial Seek (when video changes)
    useEffect(() => {
        // Reset ready state when videoId changes
        setIsReady(false);
    }, [roomState?.videoId]);

    useEffect(() => {
        if (roomState && isReady && playerRef.current) {
            const expected = SyncManager.getExpectedTime(roomState);
            // Force seek on video change
            playerRef.current.seekTo(expected, true);
        }
    }, [roomState?.videoId, isReady]);

    // High-frequency Sync Loop
    useEffect(() => {
        if (!roomState || !isReady) return;

        syncIntervalRef.current = setInterval(async () => {
            if (!playerRef.current) return;

            try {
                // Get player status
                // Note: getCurrentTime is async.
                const currentTime = await playerRef.current.getCurrentTime();

                // We assume player is playing if roomState says so + we are ready.
                // But better to check actual player state if possible? 
                // YouTube Iframe doesn't give sync "isPlaying" easily without event listeners.
                // We'll trust our derived state for now and let the loop correct it.

                const action = SyncManager.getAction(
                    roomState,
                    currentTime,
                    !roomState.paused // Assuming if room is playing, we should be playing
                );

                if (action.type === 'SEEK' && typeof action.payload === 'number') {
                    playerRef.current.seekTo(action.payload, true);
                }

                // NOTE: 'PLAY' and 'PAUSE' might be redundant if we just pass `play={!roomState.paused}` prop to component.
                // React props are usually better for Play/Pause state than imperative commands.
                // We will rely on Props for Play/Pause, and this loop ONLY for SEEK (Drift).

            } catch (e) {
                // Ignore errors (player might be loading)
            }
        }, 1000); // Check every second

        return () => {
            if (syncIntervalRef.current) clearInterval(syncIntervalRef.current);
        };
    }, [roomState, isReady]);

    const onReady = useCallback(() => setIsReady(true), []);

    const onChangeState = useCallback((state: string) => {
        if (state === 'ended' && isDJ) {
            console.log('[useSyncPlayer] Video Ended. Emitting video_ended.');
            socket.emit('video_ended', { roomId });
        }
    }, [isDJ, roomId]);

    return {
        playerRef,
        onReady,
        onChangeState,
        isReady
    };
};
