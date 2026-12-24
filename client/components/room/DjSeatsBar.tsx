import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { socket } from '../../services/socket';

interface Props {
    roomId: string;
    userId: string | null;
    seats: string[];
    djCount: number;
    /** The DJ whose song is playing (in control). */
    djId: string | null;
    usernames: Record<string, string>;
    canRequest: boolean;
}

/** Personal-lists rooms with several DJs: the rotation, and taking / leaving a seat. */
export default function DjSeatsBar({ roomId, userId, seats, djCount, djId, usernames, canRequest }: Props) {
    const mine = !!userId && seats.includes(userId);
    const free = seats.length < djCount;

    return (
        <View className="flex-row items-center flex-wrap mb-2 px-1">
            <Text className="text-gray-400 text-xs mr-2">DJs taking turns ({seats.length}/{djCount})</Text>
            {seats.map(seat => {
                const playing = seat === djId;
                return (
                    <View
                        key={seat}
                        className={`flex-row items-center rounded-full px-2 py-0.5 mr-1.5 mb-1 border ${playing ? 'border-primary bg-primary/20' : 'border-gray-700 bg-surface'}`}
                    >
                        {playing && <Ionicons name="headset" size={11} color="white" style={{ marginRight: 4 }} />}
                        <Text className={`text-xs ${playing ? 'text-white font-bold' : 'text-gray-300'}`}>
                            {seat === userId ? 'You' : usernames[seat] || 'DJ'}
                        </Text>
                    </View>
                );
            })}
            {mine ? (
                seats.length > 1 && (
                    <TouchableOpacity onPress={() => socket.emit('leave_dj_seat', { roomId })} className="px-2 py-0.5 mb-1">
                        <Text className="text-gray-400 text-xs">Leave seat</Text>
                    </TouchableOpacity>
                )
            ) : (free || canRequest) && (
                <TouchableOpacity
                    onPress={() => socket.emit('request_dj', { roomId })}
                    className="bg-gray-800 px-3 py-0.5 rounded-full border border-gray-600 mb-1"
                >
                    <Text className="text-xs text-gray-200">{free ? 'Take a seat' : 'Request a seat'}</Text>
                </TouchableOpacity>
            )}
        </View>
    );
}
