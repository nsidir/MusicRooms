import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Platform, useWindowDimensions, View } from 'react-native';
import YoutubePlayer from 'react-native-youtube-iframe';
import { RoomVideoState } from '../systems/sync/SyncManager';

interface Props {
    videoState: RoomVideoState;
    isDJ: boolean;
    roomId: string;
    playerRef: any;
    onReady: () => void;
    onChangeState: (state: string) => void;
    onPlayerError: (reason: string) => void;
}

export default function MusicPlayer({ videoState, isDJ, playerRef, onReady, onChangeState, onPlayerError }: Props) {
    const { height: windowHeight } = useWindowDimensions();
    const [containerWidth, setContainerWidth] = useState(0);

    const onLayout = useCallback((event: any) => {
        setContainerWidth(event.nativeEvent.layout.width);
    }, []);

    // 16:9, but never taller than half the window so the queue and
    // track input below the player stay on screen
    const containerHeight = Math.min(
        containerWidth > 0 ? containerWidth * 9 / 16 : 220,
        Math.max(220, windowHeight * 0.5)
    );

    return (
        <View
            className="w-full bg-black rounded-xl overflow-hidden shadow-2xl shadow-primary/20 border border-gray-800 items-center"
            style={{ height: containerHeight }}
            onLayout={onLayout}
        >
            {Platform.OS === 'web' ? (
                <React.Suspense fallback={<View className="flex-1 justify-center items-center h-full bg-black"><ActivityIndicator color="#E11D48" /></View>}>
                    <WebMusicPlayer
                        videoState={videoState}
                        isDJ={isDJ}
                        onReady={onReady}
                        onChangeState={onChangeState}
                        onPlayerError={onPlayerError}
                        playerRef={playerRef}
                        width={containerHeight * 16 / 9}
                        height={containerHeight}
                    />
                </React.Suspense>
            ) : (
                <View className="w-full h-full bg-transparent rounded-lg">
                    <YoutubePlayer
                        key={isDJ ? 'dj' : 'listener'}
                        ref={playerRef}
                        height={containerHeight}
                        play={!videoState.paused}
                        videoId={videoState.videoId}
                        forceAndroidAutoplay={true}
                        initialPlayerParams={{
                            modestbranding: true,
                            controls: isDJ,
                        }}
                        onChangeState={onChangeState}
                        onReady={onReady}
                        onError={onPlayerError}
                        webViewProps={{
                            androidLayerType: 'hardware'
                        }}
                    />
                </View>
            )}
        </View>
    );
}

// Lazy load web player to avoid import errors on native
const WebMusicPlayer = React.lazy(() => import('./WebMusicPlayer'));
