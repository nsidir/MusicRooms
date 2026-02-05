import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, SafeAreaView, KeyboardAvoidingView, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

export default function HomeScreen() {
    const [roomId, setRoomId] = useState('');
    const [username, setUsername] = useState('');
    const router = useRouter();

    const handleJoin = () => {
        if (roomId.trim() && username.trim()) {
            router.push({
                pathname: "/room/[id]",
                params: { id: roomId, username }
            });
        }
    };

    return (
        <SafeAreaView className="flex-1 bg-dark">
            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                className="flex-1 justify-center items-center p-6"
            >
                <View className="items-center mb-12">
                    <Text className="text-5xl text-primary font-bold tracking-tighter">MusicRoom</Text>
                    <Text className="text-gray-400 mt-2 text-lg">Listen together, live.</Text>
                </View>

                <View className="w-full max-w-sm bg-surface p-8 rounded-3xl shadow-lg border border-gray-800">
                    <Text className="text-gray-300 mb-2 font-medium ml-1">Username</Text>
                    <TextInput
                        className="bg-dark/50 text-white p-5 rounded-2xl mb-4 text-xl border border-gray-700 focus:border-primary placeholder:text-gray-600"
                        placeholder="Your Name"
                        placeholderTextColor="#555"
                        value={username}
                        onChangeText={setUsername}
                    />

                    <Text className="text-gray-300 mb-2 font-medium ml-1">Room Code</Text>
                    <TextInput
                        className="bg-dark/50 text-white p-5 rounded-2xl mb-6 text-xl border border-gray-700 focus:border-primary placeholder:text-gray-600"
                        placeholder="e.g. chill-vibes"
                        placeholderTextColor="#555"
                        value={roomId}
                        onChangeText={setRoomId}
                        autoCapitalize="none"
                    />
                    <TouchableOpacity
                        className={`bg-primary p-5 rounded-2xl items-center shadow-lg shadow-primary/30 active:scale-95 transition-transform ${(!roomId || !username) ? 'opacity-50' : ''}`}
                        onPress={handleJoin}
                        disabled={!roomId || !username}
                    >
                        <Text className="text-white font-bold text-xl">Join Room</Text>
                    </TouchableOpacity>
                </View>

                <StatusBar style="light" />
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}
