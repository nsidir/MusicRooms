import React, { useRef, useEffect, useState, useCallback } from 'react';
import YouTube, { YouTubeProps } from 'react-youtube';
import { View, Text, TouchableOpacity } from 'react-native';
import { RoomVideoState, SyncManager } from '../systems/sync/SyncManager';

interface Props {
    videoState: RoomVideoState;
    isDJ: boolean;
    onReady: () => void;
    onChangeState: (state: string) => void;
    onPlayerError: (reason: string) => void;
    playerRef: any; // parent-facing facade: seekTo / getCurrentTime / playVideo / pauseVideo
    width: number;
    height: number;
}

const YT_STATE_MAP: { [key: number]: string } = {
    [-1]: 'unstarted',
    0: 'ended',
    1: 'playing',
    2: 'paused',
    3: 'buffering',
    5: 'cued'
};

// IFrame API error codes → the same reason strings react-native-youtube-iframe
// uses, so the sync layer handles both platforms uniformly.
const YT_ERROR_MAP: { [key: number]: string } = {
    2: 'invalid_parameter',
    5: 'html5_error',
    100: 'video_not_found',
    101: 'embed_not_allowed',
    150: 'embed_not_allowed'
};

export default function WebMusicPlayer({ videoState, isDJ, onReady, onChangeState, onPlayerError, playerRef, width, height }: Props) {
    const internalPlayerRef = useRef<any>(null);
    const [playerState, setPlayerState] = useState('unstarted');
    const [showJoinOverlay, setShowJoinOverlay] = useState(false);

    const onPlayerReady = (event: any) => {
        internalPlayerRef.current = event.target;
        onReady();
    };

    const onPlayerStateChange = (event: any) => {
        const stateStr = YT_STATE_MAP[event.data] || 'unknown';
        setPlayerState(stateStr);
        onChangeState(stateStr);
    };

    const onPlayerErrorEvent = (event: any) => {
        onPlayerError(YT_ERROR_MAP[event.data] || 'unknown');
    };

    // Expose a stable imperative facade to the sync system
    useEffect(() => {
        if (!playerRef) return;
        playerRef.current = {
            seekTo: (seconds: number, allowSeekAhead: boolean) => {
                try { internalPlayerRef.current?.seekTo?.(seconds, allowSeekAhead); } catch (e) { }
            },
            getCurrentTime: async () => {
                try { return internalPlayerRef.current?.getCurrentTime?.() ?? 0; } catch (e) { return 0; }
            },
            playVideo: () => {
                try { internalPlayerRef.current?.playVideo?.(); } catch (e) { }
            },
            pauseVideo: () => {
                try { internalPlayerRef.current?.pauseVideo?.(); } catch (e) { }
            }
        };
        return () => { playerRef.current = null; };
    }, [playerRef]);

    // Listener enforcement: follow the room's play/pause state imperatively.
    // (The DJ drives their own player via the visible controls.)
    useEffect(() => {
        if (isDJ || !internalPlayerRef.current) return;

        if (videoState.paused && (playerState === 'playing' || playerState === 'buffering')) {
            internalPlayerRef.current.pauseVideo?.();
        } else if (!videoState.paused && (playerState === 'paused' || playerState === 'cued' || playerState === 'unstarted')) {
            internalPlayerRef.current.playVideo?.();
        }
    }, [videoState.paused, playerState, isDJ]);

    // Browsers block unmuted autoplay without a user gesture. If we should be
    // playing but aren't after a moment, offer a tap-to-join button.
    useEffect(() => {
        const stuck = !isDJ && !videoState.paused &&
            (playerState === 'unstarted' || playerState === 'paused' || playerState === 'cued');

        if (!stuck) {
            setShowJoinOverlay(false);
            return;
        }
        const timer = setTimeout(() => setShowJoinOverlay(true), 1500);
        return () => clearTimeout(timer);
    }, [playerState, videoState.paused, isDJ]);

    const handleJoinPlayback = useCallback(() => {
        const player = internalPlayerRef.current;
        if (!player) return;
        try {
            player.seekTo(SyncManager.getExpectedTime(videoState), true);
            player.playVideo();
        } catch (e) { }
    }, [videoState]);

    const opts: YouTubeProps['opts'] = {
        height: height.toString(),
        width: width.toString(),
        playerVars: {
            autoplay: 1,
            controls: isDJ ? 1 : 0,
            disablekb: isDJ ? 0 : 1,
            modestbranding: 1,
            rel: 0,
            origin: typeof window !== 'undefined' ? window.location.origin : undefined,
        },
    };

    return (
        <View style={{ width, height, overflow: 'hidden' }}>
            <YouTube
                key={isDJ ? 'dj' : 'listener'}
                videoId={videoState.videoId}
                opts={opts}
                onReady={onPlayerReady}
                onStateChange={onPlayerStateChange}
                onError={onPlayerErrorEvent}
            />
            {showJoinOverlay && (
                <TouchableOpacity
                    onPress={handleJoinPlayback}
                    style={{
                        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
                        backgroundColor: 'rgba(0,0,0,0.75)',
                        justifyContent: 'center', alignItems: 'center'
                    }}
                >
                    <View style={{
                        backgroundColor: '#E11D48', paddingHorizontal: 24, paddingVertical: 12,
                        borderRadius: 999
                    }}>
                        <Text style={{ color: 'white', fontWeight: 'bold', fontSize: 16 }}>▶  Tap to listen</Text>
                    </View>
                </TouchableOpacity>
            )}
        </View>
    );
}
