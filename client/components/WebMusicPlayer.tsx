import React, { useRef, useEffect } from 'react';
import YouTube, { YouTubeProps } from 'react-youtube';
import { View } from 'react-native';
import { RoomVideoState } from '../systems/sync/SyncManager';

interface Props {
    videoState: RoomVideoState;
    isDJ: boolean;
    onReady: () => void;
    onChangeState: (state: string) => void;
    // We pass a MutableRefObject to expose the player instance to the parent
    // The parent expects a structure like { seekTo: (t, a) => void, getCurrentTime: () => Promise<number> }
    playerRef: any;
    width: number;
    height: number;
}

export default function WebMusicPlayer({ videoState, isDJ, onReady, onChangeState, playerRef, width, height }: Props) {
    const internalPlayerRef = useRef<any>(null);

    const opts: YouTubeProps['opts'] = {
        height: height.toString(),
        width: width.toString(),
        playerVars: {
            // https://developers.google.com/youtube/player_parameters
            autoplay: 1,
            controls: isDJ ? 1 : 0,
            start: 0, // We handle seek manually via SyncManager
            modestbranding: 1,
            rel: 0,
            origin: window.location.origin, // Fixes postMessage origin mismatch warning
        },
    };

    const onPlayerReady = (event: any) => {
        internalPlayerRef.current = event.target;
        onReady();
    };

    const onPlayerStateChange = (event: any) => {
        // Map YouTube State constants to strings if needed, 
        // or just pass the raw state if that's what SyncManager expects?
        // useSyncPlayer expects strings: 'ended', 'playing', 'paused', 'buffering'
        // YT API: -1 (unstarted), 0 (ended), 1 (playing), 2 (paused), 3 (buffering), 5 (cued)

        const stateMap: { [key: number]: string } = {
            0: 'ended',
            1: 'playing',
            2: 'paused',
            3: 'buffering',
            5: 'cued'
        };

        const stateStr = stateMap[event.data] || 'unknown';
        onChangeState(stateStr);
    };

    // Expose API to parent via playerRef
    useEffect(() => {
        if (playerRef) {
            playerRef.current = {
                seekTo: (seconds: number, allowSeekAhead: boolean) => {
                    if (internalPlayerRef.current && typeof internalPlayerRef.current.seekTo === 'function') {
                        try {
                            internalPlayerRef.current.seekTo(seconds, allowSeekAhead);
                        } catch (e) {
                            console.warn('[WebMusicPlayer] seekTo failed', e);
                        }
                    }
                },
                getCurrentTime: async () => {
                    if (internalPlayerRef.current && typeof internalPlayerRef.current.getCurrentTime === 'function') {
                        try {
                            return internalPlayerRef.current.getCurrentTime();
                        } catch (e) {
                            return 0;
                        }
                    }
                    return 0;
                }
            };
        }
    }, [playerRef]);

    return (
        <View style={{ width, height, overflow: 'hidden' }}>
            <YouTube
                videoId={videoState.videoId}
                opts={opts}
                onReady={onPlayerReady}
                onStateChange={onPlayerStateChange}
            />
        </View>
    );
}
