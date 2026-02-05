import React, { useCallback, useMemo, useState } from 'react';
import { View, ActivityIndicator, Platform } from 'react-native';
import YoutubePlayer, { YoutubeIframeRef } from 'react-native-youtube-iframe';
import { SyncManager, RoomVideoState } from '../systems/sync/SyncManager';

interface Props {
    videoState: RoomVideoState;
    isDJ: boolean;
    roomId: string; // Kept for consistency, though Sync handled in hook
    playerRef: React.RefObject<YoutubeIframeRef | null>;
    onReady: () => void;
    onChangeState: (state: string) => void;
}

export default function MusicPlayer({ videoState, isDJ, playerRef, onReady, onChangeState }: Props) {
    const [containerHeight, setContainerHeight] = useState(220);

    const onLayout = useCallback((event: any) => {
        const { width } = event.nativeEvent.layout;
        setContainerHeight(width * 9 / 16);
    }, []);

    const initialParams = useMemo(() => {
        return {
            start: 0,
            modestbranding: true,
            controls: isDJ, // Controls might still trigger reload if changed, but DJ status rarely changes mid-song
        };
    }, []); // Empty dependency array = stable props = no reload

    const isPlaying = !videoState.paused;

    return (
        <View className="w-full bg-black rounded-xl overflow-hidden shadow-2xl shadow-primary/20 border border-gray-800" onLayout={onLayout}>
            {Platform.OS === 'web' ? (
                <React.Suspense fallback={<View className="flex-1 justify-center items-center h-full bg-black"><ActivityIndicator color="#E11D48" /></View>}>
                    <WebMusicPlayer
                        videoState={videoState}
                        isDJ={isDJ}
                        onReady={onReady}
                        onChangeState={onChangeState}
                        playerRef={playerRef}
                        width={containerHeight * 16 / 9}
                        height={containerHeight}
                    />
                </React.Suspense>
            ) : (
                <YoutubePlayer
                    ref={playerRef}
                    height={containerHeight}
                    play={isPlaying}
                    videoId={videoState.videoId}
                    initialPlayerParams={initialParams}
                    onChangeState={onChangeState}
                    onReady={onReady}
                    webViewProps={{
                        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.114 Safari/537.36',
                        androidLayerType: 'hardware'
                    }}
                />
            )}
        </View>
    );
}

// Lazy load web player to avoid import errors on native
const WebMusicPlayer = React.lazy(() => import('./WebMusicPlayer'));
