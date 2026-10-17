import React, { useState, useEffect } from 'react';
import { View, Text, TextInput, TouchableOpacity, Pressable, KeyboardAvoidingView, Platform, FlatList, RefreshControl, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { registry, RoomInfo } from '../systems/registry/RegistryManager';
import { initializeSocket, socket } from '../services/socket';
import AsyncStorage from '@react-native-async-storage/async-storage';

export default function HomeScreen() {
    const [username, setUsername] = useState('');
    const [isAuthenticated, setIsAuthenticated] = useState(false);
    const [showProfileMenu, setShowProfileMenu] = useState(false);
    const [roomName, setRoomName] = useState('');
    const [activeRooms, setActiveRooms] = useState<RoomInfo[]>([]);
    const [refreshing, setRefreshing] = useState(false);
    const router = useRouter();

    useEffect(() => {
        const init = async () => {
            // Check Auth
            const token = await AsyncStorage.getItem('authToken');
            const storedName = await AsyncStorage.getItem('username');

            if (token && storedName) {
                setIsAuthenticated(true);
                setUsername(storedName);
            }

            // Restore session/connect
            await initializeSocket();

            // Subscribe
            registry.requestRooms();
        };
        init();

        const unsubscribe = registry.subscribe((rooms) => {
            setActiveRooms(rooms);
            setRefreshing(false);
        });

        // Listen for socket auth success (in case of fresh connect)
        const onAuthSuccess = ({ username }: { username: string }) => {
            setIsAuthenticated(true);
            setUsername(username);
        };
        socket.on('auth_success', onAuthSuccess);

        return () => {
            unsubscribe();
            // Remove only our handler — the module-level listener in
            // services/socket.ts persists credentials and must survive.
            socket.off('auth_success', onAuthSuccess);
        };
    }, []);

    const onRefresh = () => {
        setRefreshing(true);
        registry.requestRooms();
    };

    const handleLogout = async () => {
        await AsyncStorage.multiRemove(['authToken', 'userId', 'username']);
        setIsAuthenticated(false);
        setUsername('');
        socket.disconnect();
        socket.auth = {};
        // Reconnect as guest or stay disconnected?
        // Usually assume guest flow or simple reset
    };

    const handleViewProfile = () => {
        setShowProfileMenu(false);
        router.push({
            pathname: "/profile/[username]",
            params: { username }
        });
    };

    const handleCreateRoom = async () => {
        if (!username.trim()) return alert('Please enter a username or login');
        if (!roomName.trim()) return alert('Please enter a room name');

        // Make sure we're connected under the right identity (guest name included)
        await initializeSocket(username.trim());

        // Generate random room ID
        const roomId = 'room-' + Math.random().toString(36).substring(7);

        // Register/Create Room on Server
        registry.createRoom(roomId, roomName, 'default');
        setRoomName('');

        // Navigate
        router.push({
            pathname: "/room/[id]",
            params: { id: roomId, username }
        });
    };

    const handleJoinRoom = async (roomId: string) => {
        if (!username.trim()) return alert('Please enter a username or login');
        await initializeSocket(username.trim());
        router.push({
            pathname: "/room/[id]",
            params: { id: roomId, username }
        });
    };

    const renderRoomItem = ({ item }: { item: RoomInfo }) => (
        <TouchableOpacity
            className="bg-surface p-4 mb-3 rounded-xl border border-gray-700 flex-row justify-between items-center active:bg-gray-800"
            onPress={() => handleJoinRoom(item.roomId)}
        >
            <View>
                <Text className="text-white font-bold text-lg">{item.name}</Text>
                <View className="flex-row items-center mt-0.5">
                    <Ionicons name="people" size={12} color="#9CA3AF" />
                    <Text className="text-gray-400 text-xs ml-1">{item.users?.length || 0} listening</Text>
                </View>
            </View>
            <View className="bg-primary/20 px-3 py-1 rounded-full">
                <Text className="text-primary text-xs font-bold">Join</Text>
            </View>
        </TouchableOpacity>
    );

    return (
        <SafeAreaView className="flex-1 bg-dark">
            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                className="flex-1 p-6"
            >
                {isAuthenticated && (
                    <>
                        <TouchableOpacity
                            onPress={() => setShowProfileMenu(prev => !prev)}
                            className="absolute top-6 right-6 z-20 w-10 h-10 rounded-full bg-primary items-center justify-center"
                        >
                            <Text className="text-white font-bold text-sm">
                                {username?.charAt(0).toUpperCase()}
                            </Text>
                        </TouchableOpacity>

                        {showProfileMenu && (
                            <>
                                {/* Backdrop to close on outside tap */}
                                <Pressable
                                    onPress={() => setShowProfileMenu(false)}
                                    className="absolute inset-0 z-10"
                                    style={{ width: '100%', height: '100%' }}
                                />

                                {/* Popup panel */}
                                <View className="absolute top-20 right-6 z-20 bg-surface border border-gray-700 rounded-xl p-4 w-48 shadow-lg">
                                    <Text className="text-gray-400 text-xs">Welcome back,</Text>
                                    <Text className="text-white font-bold text-lg mb-3">{username}</Text>
                                    <TouchableOpacity
                                        onPress={handleViewProfile}
                                        className="bg-gray-800 px-4 py-2 rounded-lg items-center mb-2"
                                    >
                                        <Text className="text-gray-300 font-bold text-xs">View Profile</Text>
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                        onPress={() => {
                                            setShowProfileMenu(false);
                                            handleLogout();
                                        }}
                                        className="bg-gray-800 px-4 py-2 rounded-lg items-center"
                                    >
                                        <Text className="text-gray-300 font-bold text-xs">Logout</Text>
                                    </TouchableOpacity>
                                </View>
                            </>
                        )}
                    </>
                )}

                <View className="items-center mb-8 mt-4">
                    <Text className="text-4xl text-primary font-bold tracking-tighter">MusicRooms</Text>
                    <Text className="text-gray-400 mt-1">Listen together, live.</Text>
                </View>

                {/* Auth Section */}
                <View className="mb-6">
                    {!isAuthenticated && (
                        <View className="flex-row gap-4">
                            <TouchableOpacity
                                className="flex-1 bg-surface border border-gray-700 p-4 rounded-xl items-center active:bg-gray-800"
                                onPress={() => router.push('/auth/login')}
                            >
                                <Text className="text-white font-bold">Login</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                className="flex-1 bg-primary p-4 rounded-xl items-center active:bg-rose-700"
                                onPress={() => router.push('/auth/signup')}
                            >
                                <Text className="text-white font-bold">Sign Up</Text>
                            </TouchableOpacity>
                        </View>
                    )}
                </View>

                {/* Create Room */}
                <View className="mb-6">
                    <Text className="text-gray-300 mb-2 font-medium ml-1">Create New Room</Text>
                    <View className="flex-row gap-2">
                        <TextInput
                            className="flex-1 bg-surface text-white p-4 rounded-xl border border-gray-700 focus:border-primary"
                            placeholder="Room Name (e.g. Chill Vibes)"
                            placeholderTextColor="#666"
                            value={roomName}
                            onChangeText={setRoomName}
                        />
                        <TouchableOpacity
                            className={`bg-primary px-4 rounded-xl justify-center items-center ${(!username || !roomName) ? 'opacity-50' : ''}`}
                            onPress={handleCreateRoom}
                            disabled={!username || !roomName}
                        >
                            <Ionicons name="add" size={24} color="white" />
                        </TouchableOpacity>
                    </View>
                    {!isAuthenticated && !username && (
                        <Text className="text-gray-500 text-xs mt-2 ml-1">
                            * You can create a room with a guest nickname below if you don&apos;t want to login.
                        </Text>
                    )}
                </View>

                {/* Guest Input (Only if not authed) */}
                {!isAuthenticated && (
                    <View className="mb-6">
                        <Text className="text-gray-300 mb-2 font-medium ml-1">Guest Nickname</Text>
                        <TextInput
                            className="bg-surface text-white p-4 rounded-xl border border-gray-700 focus:border-primary text-lg"
                            placeholder="Enter nickname..."
                            placeholderTextColor="#666"
                            value={username}
                            onChangeText={setUsername}
                        />
                    </View>
                )}

                {/* Actions */}
                <View className="flex-1">
                    <View className="flex-row justify-between items-center mb-4">
                        <Text className="text-white text-xl font-bold">Active Rooms</Text>
                        <TouchableOpacity onPress={onRefresh} className="bg-gray-800 p-2 rounded-lg">
                            <Ionicons name="refresh" size={16} color="#ccc" />
                        </TouchableOpacity>
                    </View>

                    {activeRooms.length === 0 ? (
                        <View className="flex-1 justify-center items-center opacity-50">
                            <Ionicons name="globe-outline" size={64} color="#666" />
                            <Text className="text-gray-500 mt-4 text-center">No active rooms found.{'\n'}Be the first to create one!</Text>
                        </View>
                    ) : (
                        <FlatList
                            data={activeRooms}
                            keyExtractor={item => item.roomId}
                            renderItem={renderRoomItem}
                            refreshControl={
                                <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#E11D48" />
                            }
                        />
                    )}
                </View>

                <StatusBar style="light" />
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}
