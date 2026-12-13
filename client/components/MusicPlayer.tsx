import React from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';
import YoutubePlayer from 'react-native-youtube-iframe';
import { RoomVideoState } from '../systems/sync/SyncManager';
import AudioCover from './AudioCover';
import { YOUTUBE_COMMANDS_SCRIPT } from '../systems/sync/youtubeCommands';

interface Props {
    videoState: RoomVideoState;
    isDJ: boolean;
    /** Enforce play/pause from `videoState` (web; native always follows the `play` prop). */
    controlled: boolean;
    /** 0..100 — mix gain for this deck. */
    volume: number;
    allowJoinOverlay: boolean;
    /** Cover the picture (audio-only rooms). */
    hideVideo: boolean;
    /** Native: the DJ gets the embed's own controls (not when the transport bar drives playback). */
    nativeControls: boolean;
    playerRef: any;
    width: number;
    height: number;
    onReady: () => void;
    onChangeState: (state: string) => void;
    onPlayerError: (reason: string) => void;
}

/** One YouTube player, sized by its parent (see DeckStage): react-youtube on web, the iframe embed on native. */
export default function MusicPlayer({
    videoState, isDJ, controlled, volume, allowJoinOverlay, hideVideo, nativeControls, playerRef, width, height,
    onReady, onChangeState, onPlayerError
}: Props) {
    if (Platform.OS === 'web') {
        return (
            <React.Suspense fallback={<View className="flex-1 justify-center items-center h-full bg-black"><ActivityIndicator color="#E11D48" /></View>}>
                <WebMusicPlayer
                    videoState={videoState}
                    isDJ={isDJ}
                    controlled={controlled}
                    volume={volume}
                    allowJoinOverlay={allowJoinOverlay}
                    hideVideo={hideVideo}
                    onReady={onReady}
                    onChangeState={onChangeState}
                    onPlayerError={onPlayerError}
                    playerRef={playerRef}
                    width={width}
                    height={height}
                />
            </React.Suspense>
        );
    }

    return (
        <View className="w-full h-full bg-transparent rounded-lg">
            <YoutubePlayer
                key={isDJ && nativeControls ? 'dj' : 'listener'}
                ref={playerRef}
                height={height}
                play={!videoState.paused}
                videoId={videoState.videoId}
                volume={Math.round(volume)}
                mute={volume <= 0}
                forceAndroidAutoplay={true}
                initialPlayerParams={{
                    modestbranding: true,
                    controls: isDJ && nativeControls,
                }}
                onChangeState={onChangeState}
                onReady={onReady}
                onError={onPlayerError}
                webViewProps={{
                    androidLayerType: 'hardware',
                    // Without it, play / pause / volume from the props never reach the player
                    injectedJavaScript: YOUTUBE_COMMANDS_SCRIPT,
                }}
            />
            {hideVideo && <AudioCover video={videoState} />}
        </View>
    );
}

// Lazy load web player to avoid import errors on native
const WebMusicPlayer = React.lazy(() => import('./WebMusicPlayer'));
