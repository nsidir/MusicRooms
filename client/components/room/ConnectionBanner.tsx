import React from 'react';
import { ActivityIndicator, Platform, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { isOffline, useConnection } from '../../services/connection';

/**
 * Shown in a room while the connection is down: the room reconnects (and
 * rejoins) by itself; the song already playing keeps going meanwhile.
 */
export default function ConnectionBanner() {
    const router = useRouter();
    const connection = useConnection();
    if (!isOffline(connection)) return null;

    return (
        <View className="flex-row items-center bg-surface border border-yellow-700/60 rounded-xl px-3 py-2 mb-3">
            <ActivityIndicator size="small" color="#EAB308" />
            <Text className="text-gray-200 text-xs flex-1 ml-2">
                {connection.internet ? 'Lost the server. Reconnecting…' : 'No internet. Reconnecting when you’re back online…'}
            </Text>
            {Platform.OS !== 'web' && (
                <TouchableOpacity onPress={() => router.push('/downloads')} className="px-2 py-1" accessibilityRole="button">
                    <Text className="text-primary text-xs font-bold">My music</Text>
                </TouchableOpacity>
            )}
        </View>
    );
}
