import React from 'react';
import { Image, Text, View } from 'react-native';
import { RoomVideoState } from '../systems/sync/SyncManager';

/**
 * Opaque cover over a player in audio-only rooms: artwork and title in place of
 * the video. The player stays mounted underneath, and the cover takes its taps.
 */
export default function AudioCover({ video }: { video: RoomVideoState }) {
    return (
        <View
            className="bg-surface flex-row items-center px-4"
            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
        >
            <Image
                source={{ uri: `https://i.ytimg.com/vi/${video.videoId}/mqdefault.jpg` }}
                style={{ width: 96, height: 96, borderRadius: 8, backgroundColor: '#222' }}
                resizeMode="cover"
            />
            <View className="flex-1 ml-4">
                <Text className="text-white text-base font-bold" numberOfLines={2}>{video.title || video.videoId}</Text>
                <Text className="text-gray-400 text-xs mt-1">Audio only</Text>
            </View>
        </View>
    );
}
