import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ConnectionState, retryConnection } from '../services/connection';

/** Web's home page while offline (the mobile app shows the phone's music instead). */
export default function OfflinePanel({ connection }: { connection: ConnectionState }) {
    const noInternet = !connection.internet;
    return (
        <View className="flex-1 items-center justify-center px-6 py-10">
            <Ionicons name="cloud-offline-outline" size={40} color="#9CA3AF" />
            <Text className="text-white text-xl font-bold mt-4 text-center">
                {noInternet ? 'You’re offline' : 'MusicRooms is unavailable right now'}
            </Text>
            <Text className="text-gray-400 text-sm mt-2 text-center">
                {noInternet ? 'Rooms come back when your connection does.' : 'It reconnects on its own when the server is back.'}
            </Text>
            <TouchableOpacity
                onPress={retryConnection}
                className="flex-row items-center px-5 py-3 rounded-full mt-6 border border-gray-700"
                accessibilityRole="button"
            >
                <Ionicons name="refresh" size={16} color="#ccc" />
                <Text className="text-gray-300 font-bold ml-2">Try again</Text>
            </TouchableOpacity>
        </View>
    );
}
