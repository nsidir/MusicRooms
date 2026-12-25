import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, KeyboardAvoidingView, Platform, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from '../../services/api';
import { initializeSocket } from '../../services/socket';

export default function LoginScreen() {
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [loading, setLoading] = useState(false);
    const router = useRouter();

    const handleLogin = async () => {
        if (loading) return; // Enter again while the request is on its way
        if (!username || !password) return alert("Please fill all fields");

        setLoading(true);
        try {
            const user = await api.post('/api/login', { username, password });

            // Save Auth
            await AsyncStorage.setItem('authToken', user.token);
            await AsyncStorage.setItem('userId', user.userId);
            await AsyncStorage.setItem('username', user.username);

            // Reconnect the socket under the logged-in identity
            await initializeSocket();

            // Navigate Home
            router.replace('/');
        } catch (error: any) {
            alert(error.message);
        } finally {
            setLoading(false);
        }
    };

    return (
        <SafeAreaView className="flex-1 bg-dark">
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} className="flex-1 justify-center p-6">
                <TouchableOpacity onPress={() => router.back()} className="absolute top-12 left-6 z-10">
                    <Ionicons name="arrow-back" size={24} color="white" />
                </TouchableOpacity>

                <View className="items-center mb-8">
                    <Text className="text-4xl text-primary font-bold tracking-tighter">Welcome Back</Text>
                    <Text className="text-gray-400 mt-2">Sign in to continue</Text>
                </View>

                <View className="space-y-4">
                    <View>
                        <Text className="text-gray-300 mb-2 font-medium ml-1">Username</Text>
                        <TextInput
                            className="bg-surface text-white p-4 rounded-xl border border-gray-700 focus:border-primary text-lg"
                            placeholder="Enter your username"
                            placeholderTextColor="#666"
                            value={username}
                            onChangeText={setUsername}
                            autoCapitalize="none"
                        />
                    </View>

                    <View className="mt-4">
                        <Text className="text-gray-300 mb-2 font-medium ml-1">Password</Text>
                        <TextInput
                            className="bg-surface text-white p-4 rounded-xl border border-gray-700 focus:border-primary text-lg"
                            placeholder="Enter your password"
                            placeholderTextColor="#666"
                            value={password}
                            onChangeText={setPassword}
                            onSubmitEditing={handleLogin}
                            secureTextEntry
                        />
                    </View>

                    <TouchableOpacity
                        className={`bg-primary p-4 rounded-xl items-center mt-6 ${loading ? 'opacity-50' : ''}`}
                        onPress={handleLogin}
                        disabled={loading}
                    >
                        {loading ? <ActivityIndicator color="white" /> : <Text className="text-white font-bold text-lg">Login</Text>}
                    </TouchableOpacity>

                    <View className="flex-row justify-center mt-4">
                        <Text className="text-gray-400">Don&apos;t have an account? </Text>
                        <TouchableOpacity onPress={() => router.push('/auth/signup')}>
                            <Text className="text-primary font-bold">Sign Up</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}
