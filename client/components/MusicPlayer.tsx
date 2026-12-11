import React from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';
import { RoomVideoState } from '../systems/sync/SyncManager';
import StreamPlayer from './StreamPlayer';

interface Props {
    videoState: RoomVideoState;
    isDJ: boolean;
    /** Enforce play/pause from `videoState` (web; native always follows the room). */
    controlled: boolean;
    /** 0..100 — mix gain for this deck. */
    volume: number;
    allowJoinOverlay: boolean;
    /** Cover the picture (audio-only rooms). */
    hideVideo: boolean;
    /** The audio engine plays this deck's track. */
    engine: boolean;
    playerRef: any;
    width: number;
    height: number;
    onReady: () => void;
    onChangeState: (state: string) => void;
    onPlayerError: (reason: string) => void;
}

/** One track player, sized by its parent (see DeckStage): the YouTube embed on web, the direct stream on native. */
export default function MusicPlayer({
    videoState, isDJ, controlled, volume, allowJoinOverlay, hideVideo, engine, playerRef, width, height,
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
        <StreamPlayer
            videoState={videoState}
            volume={volume}
            hideVideo={hideVideo}
            engine={engine}
            playerRef={playerRef}
            width={width}
            height={height}
            onReady={onReady}
            onChangeState={onChangeState}
        />
    );
}

// Lazy load web player to avoid import errors on native
const WebMusicPlayer = React.lazy(() => import('./WebMusicPlayer'));
