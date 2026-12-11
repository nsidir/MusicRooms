import React, { useRef, useState } from 'react';
import { ActivityIndicator, GestureResponderEvent, Image, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getDownloads } from '../../services/downloads';
import { isLocalSong } from '../../systems/offline/library';
import {
    currentSong, next, previous, seek, toggle, useOfflinePlayer, useOfflineProgress,
} from '../../systems/offline/player';

const ACCENT = '#E11D48';

const formatTime = (s: number): string => {
    const total = Math.max(0, Math.floor(s));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

/** The offline library's player: song, controls, and a draggable progress bar. */
export default function PlayerBar() {
    const player = useOfflinePlayer();
    const { position, duration } = useOfflineProgress();
    const song = currentSong(player);

    const [width, setWidth] = useState(0);
    const originX = useRef(0);
    const [scrub, setScrub] = useState<number | null>(null);

    if (!song) return null;

    const at = (e: GestureResponderEvent) => {
        if (width <= 0 || duration <= 0) return null;
        const x = Math.min(width, Math.max(0, e.nativeEvent.pageX - originX.current));
        return (x / width) * duration;
    };

    const shown = scrub ?? position;
    const fraction = duration > 0 ? Math.min(1, shown / duration) : 0;
    const cover = getDownloads().find(t => t.videoId === song.videoId)?.thumbnail
        ?? (isLocalSong(song.videoId) ? null : `https://i.ytimg.com/vi/${song.videoId}/mqdefault.jpg`);

    return (
        <View className="bg-surface border-t border-gray-800 px-4 pt-3 pb-3">
            <View className="flex-row items-center">
                {cover ? (
                    <Image source={{ uri: cover }} style={{ width: 48, height: 48, borderRadius: 6, backgroundColor: '#222' }} />
                ) : (
                    <View style={{ width: 48, height: 48, borderRadius: 6 }} className="bg-gray-800 items-center justify-center">
                        <Ionicons name="musical-note" size={20} color="#888" />
                    </View>
                )}
                <View className="flex-1 mx-3">
                    <Text className="text-white font-bold" numberOfLines={1}>{song.title}</Text>
                    <Text className={`text-xs mt-0.5 ${player.error ? 'text-red-400' : 'text-gray-500'}`} numberOfLines={1}>
                        {player.error ?? `${player.index + 1} of ${player.queue.length}`}
                    </Text>
                </View>
                <TouchableOpacity onPress={() => void previous()} accessibilityLabel="Previous" className="p-2">
                    <Ionicons name="play-skip-back" size={20} color="#ddd" />
                </TouchableOpacity>
                <TouchableOpacity
                    onPress={toggle}
                    accessibilityLabel={player.playing ? 'Pause' : 'Play'}
                    className="w-12 h-12 rounded-full bg-primary items-center justify-center mx-1"
                >
                    {player.loading
                        ? <ActivityIndicator color="white" />
                        : <Ionicons name={player.playing ? 'pause' : 'play'} size={22} color="white" style={player.playing ? undefined : { marginLeft: 2 }} />}
                </TouchableOpacity>
                <TouchableOpacity onPress={() => void next()} accessibilityLabel="Next" className="p-2">
                    <Ionicons name="play-skip-forward" size={20} color="#ddd" />
                </TouchableOpacity>
            </View>

            <View
                style={{ height: 28, justifyContent: 'center', marginTop: 6 }}
                onLayout={e => setWidth(e.nativeEvent.layout.width)}
                onStartShouldSetResponder={() => duration > 0}
                onMoveShouldSetResponder={() => duration > 0}
                onResponderGrant={e => {
                    originX.current = e.nativeEvent.pageX - e.nativeEvent.locationX;
                    setScrub(at(e));
                }}
                onResponderMove={e => setScrub(at(e))}
                onResponderRelease={e => {
                    const p = at(e) ?? scrub;
                    if (p !== null) seek(p);
                    setScrub(null);
                }}
                onResponderTerminate={() => setScrub(null)}
                accessibilityRole="adjustable"
                accessibilityLabel="Position"
                accessibilityValue={{ text: `${formatTime(shown)} of ${formatTime(duration)}` }}
            >
                <View pointerEvents="none" className="h-1 rounded-full bg-gray-700">
                    <View style={{ width: `${fraction * 100}%`, height: '100%', backgroundColor: ACCENT, borderRadius: 999 }} />
                    <View
                        style={{
                            position: 'absolute', top: -5, left: `${fraction * 100}%`, marginLeft: -7,
                            width: 14, height: 14, borderRadius: 7, backgroundColor: 'white',
                            transform: [{ scale: scrub !== null ? 1.2 : 1 }],
                        }}
                    />
                </View>
            </View>
            <View className="flex-row justify-between">
                <Text className="text-gray-400 text-xs" style={{ fontVariant: ['tabular-nums'] }}>{formatTime(shown)}</Text>
                <Text className="text-gray-500 text-xs" style={{ fontVariant: ['tabular-nums'] }}>
                    {duration > 0 ? formatTime(duration) : '–:––'}
                </Text>
            </View>
        </View>
    );
}
