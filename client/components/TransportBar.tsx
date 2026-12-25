'use no memo';
// Opted out of the React Compiler: this file computes values from the shared
// clock during render (playhead, blend gains, scheduled starts) and re-renders
// on a timer to advance them. Auto-memoization would cache those values on
// their props and freeze them.

import React, { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { GestureResponderEvent, LayoutChangeEvent, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { socket } from '../services/socket';
import { RoomVideoState, SyncManager } from '../systems/sync/SyncManager';
import { roomAudio, useRoomAudioSnapshot } from '../systems/audio/roomAudio';
import { pauseRoom, resumeRoom } from '../systems/sync/transport';
import VolumeControl, { FRAMED } from './VolumeControl';
import BackgroundPlaybackToggle from './BackgroundPlaybackToggle';
import DownloadButton from './DownloadButton';

interface Props {
    currentVideo: RoomVideoState;
    isDJ: boolean;
    roomId: string;
    /** No player controls (audio-only room, or a phone playing server audio): this bar is the transport. */
    hideVideo: boolean;
    /** The current track's length as its player reports it (when this bar is the transport). */
    playerDuration: { videoId: string; duration: number } | null;
    /** On a style's wooden or painted frame: cream instead of grey and red, which are lost on it. */
    framed?: boolean;
}

const ACCENT = '#E11D48';

const formatTime = (s: number | null): string => {
    if (s === null || !Number.isFinite(s)) return '–:––';
    const total = Math.max(0, Math.floor(s));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const sec = String(total % 60).padStart(2, '0');
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

/**
 * Room transport, shown while the audio engine plays the current track (DJ
 * Mix on) or the video is hidden: progress for everyone; play / pause / seek / skip for the DJ.
 *
 * In engine mode the YouTube player's own controls no longer drive the room,
 * so the DJ drives it from here (emitting the same events useSyncPlayer does).
 * Otherwise (video shown, with DJ Mix off or YouTube audio fallback) it only
 * shows the listener's volume and the DJ uses the player's controls as before.
 * The volume is everyone's own and is always there.
 */
export default function TransportBar({ currentVideo, isDJ, roomId, hideVideo, playerDuration, framed }: Props) {
    const audio = useRoomAudioSnapshot();
    const engine = audio.active[currentVideo.deck ?? 0];
    const transport = engine || hideVideo;
    const canControl = isDJ && transport;

    // Re-render a few times a second while playing
    const [, tick] = useReducer((x: number) => x + 1, 0);
    useEffect(() => {
        if (currentVideo.paused) return;
        const id = setInterval(tick, 250);
        return () => clearInterval(id);
    }, [currentVideo.paused]);

    const duration = (engine ? roomAudio.duration(currentVideo.videoId) : null)
        ?? currentVideo.analysis?.duration
        ?? (playerDuration?.videoId === currentVideo.videoId ? playerDuration.duration : null);
    const position = SyncManager.getExpectedTime(currentVideo);

    // Scrubbing: show the dragged position until the room state changes
    // (seek confirmed, or anything else that moved the playhead)
    const timelineKey = `${currentVideo.videoId}:${currentVideo.position}:${currentVideo.startedAt}`;
    const [scrubState, setScrubState] = useState<{ value: number; key: string } | null>(null);
    const scrub = scrubState && scrubState.key === timelineKey ? scrubState.value : null;
    const setScrub = (value: number | null) => setScrubState(value === null ? null : { value, key: timelineKey });

    const [width, setWidth] = useState(0);
    const onLayout = useCallback((e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width), []);

    // Page x of the bar's left edge, taken when the press starts (the press
    // lands on the bar itself; later moves may be over other elements)
    const originX = useRef(0);

    const positionAt = (e: GestureResponderEvent): number | null => {
        if (!duration || width <= 0) return null;
        const x = Math.min(width, Math.max(0, e.nativeEvent.pageX - originX.current));
        return (x / width) * duration;
    };

    const onScrubStart = (e: GestureResponderEvent) => {
        originX.current = e.nativeEvent.pageX - e.nativeEvent.locationX;
        onScrub(e);
        return true; // keeps Android's scroller from taking the touch
    };

    const onScrub = (e: GestureResponderEvent) => {
        const p = positionAt(e);
        if (p !== null) setScrub(p);
    };

    const onScrubEnd = (e: GestureResponderEvent) => {
        const p = positionAt(e) ?? scrub;
        if (p === null) return;
        setScrub(p);
        socket.emit('seek_video', { roomId, position: p });
        // If the server ignores it, drop the scrub display after a moment
        setTimeout(() => setScrubState(cur => (cur?.value === p ? null : cur)), 2000);
    };

    const togglePlay = () => (currentVideo.paused ? resumeRoom(roomId, currentVideo) : pauseRoom(roomId, currentVideo));

    const skip = () => socket.emit('play_next', { roomId });

    const shown = scrub ?? position;
    const fraction = duration ? Math.min(1, Math.max(0, shown / duration)) : 0;

    // With the video shown and no engine, the YouTube player's controls drive the room
    if (!transport) {
        return (
            <View className="flex-row items-center justify-end mt-2 px-2">
                <VolumeControl framed={framed} />
                <BackgroundPlaybackToggle framed={framed} />
            </View>
        );
    }

    return (
        <View className="flex-row items-center mt-2 px-1">
            {canControl && (
                <TouchableOpacity
                    onPress={togglePlay}
                    accessibilityLabel={currentVideo.paused ? 'Play' : 'Pause'}
                    className="w-9 h-9 rounded-full bg-primary items-center justify-center mr-2"
                >
                    <Ionicons name={currentVideo.paused ? 'play' : 'pause'} size={18} color="white" />
                </TouchableOpacity>
            )}

            <Text className="text-gray-400 text-xs w-10 text-right" style={[{ fontVariant: ['tabular-nums'] }, framed && { color: FRAMED.fill }]}>
                {formatTime(shown)}
            </Text>

            <View
                className="flex-1 mx-2 justify-center"
                style={{ height: 24 }}
                onLayout={onLayout}
                onStartShouldSetResponder={() => canControl && !!duration}
                onMoveShouldSetResponder={() => canControl && !!duration}
                onResponderGrant={onScrubStart}
                onResponderMove={onScrub}
                onResponderRelease={onScrubEnd}
                accessibilityRole={canControl ? 'adjustable' : 'progressbar'}
                accessibilityValue={duration ? { min: 0, max: Math.round(duration), now: Math.round(shown) } : undefined}
            >
                <View pointerEvents="none" className={`h-1 rounded-full overflow-hidden ${framed ? '' : 'bg-gray-700'}`} style={framed && { backgroundColor: FRAMED.track }}>
                    <View style={{ width: `${fraction * 100}%`, height: '100%', backgroundColor: framed ? FRAMED.fill : ACCENT }} />
                </View>
                {canControl && !!duration && (
                    <View
                        pointerEvents="none"
                        style={{
                            position: 'absolute', left: Math.max(0, fraction * width - 6), top: 6,
                            width: 12, height: 12, borderRadius: 6, backgroundColor: 'white'
                        }}
                    />
                )}
            </View>

            <Text className="text-gray-500 text-xs w-10" style={[{ fontVariant: ['tabular-nums'] }, framed && { color: FRAMED.fill }]}>
                {formatTime(duration)}
            </Text>

            <VolumeControl framed={framed} />
            <BackgroundPlaybackToggle framed={framed} />
            <DownloadButton video={currentVideo} framed={framed} />

            {isDJ && (
                <TouchableOpacity onPress={skip} accessibilityLabel="Skip" className="p-2 ml-1">
                    <Ionicons name="play-skip-forward" size={16} color={framed ? FRAMED.fill : '#ccc'} />
                </TouchableOpacity>
            )}
        </View>
    );
}
