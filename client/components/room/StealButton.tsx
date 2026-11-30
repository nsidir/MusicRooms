import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { socket } from '../../services/socket';

export interface StealRound {
    uid: string;
    bids: { userId: string; at: number }[];
    resolved: boolean;
    winner?: string;
}

interface Props {
    roomId: string;
    userId: string | null;
    /** uid of the song playing now (rounds are per song). */
    songUid: string | null | undefined;
    steal?: StealRound | null;
    cooldown?: Record<string, number>;
}

/**
 * "Steal" the DJ seat during a song. The first press opens a short round
 * others can join; the server draws the winner (faster presses have better
 * odds), who takes over when the next song starts.
 */
export default function StealButton({ roomId, userId, songUid, steal, cooldown }: Props) {
    if (!userId || !songUid) return null;
    const round = steal && steal.uid === songUid ? steal : null;
    const mine = !!round?.bids.some(b => b.userId === userId);
    const waiting = cooldown?.[userId];

    if (round?.resolved) return null;
    if (waiting) {
        return (
            <View className="bg-gray-800 px-3 py-1 rounded-full border border-gray-700 ml-2">
                <Text className="text-xs text-gray-500">Steal in {waiting} song{waiting > 1 ? 's' : ''}</Text>
            </View>
        );
    }
    return (
        <TouchableOpacity
            onPress={() => !mine && socket.emit('steal_dj', { roomId })}
            disabled={mine}
            accessibilityLabel="Steal the DJ seat"
            className={`px-3 py-1 rounded-full border ml-2 ${mine ? 'bg-gray-800 border-gray-600' : 'bg-primary border-primary'}`}
        >
            <Text className="text-xs text-white font-bold">
                {mine ? `Trying… (${round!.bids.length})` : round ? `🏴‍☠️ Steal (${round.bids.length} trying)` : '🏴‍☠️ Steal'}
            </Text>
        </TouchableOpacity>
    );
}
