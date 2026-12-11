import React, { useState, useEffect } from 'react';
import { View, Text, TextInput, TouchableOpacity, Pressable, KeyboardAvoidingView, Platform, FlatList, RefreshControl, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { registry, RoomInfo } from '../systems/registry/RegistryManager';
import { initializeSocket, socket } from '../services/socket';
import AsyncStorage from '@react-native-async-storage/async-storage';
import RoomOptionsModal from '../components/room/RoomOptionsModal';
import { CONTENT_OPTIONS, ContentType, GENRES, RoomSettings, genreLabel, paletteById } from '../systems/room/settings';
import { lookupInviteCode, roomCodeKey } from '../services/rooms';
import { isOffline, useConnection } from '../services/connection';
import OfflinePanel from '../components/OfflinePanel';
import MyMusic from '../components/offline/MyMusic';
import PlayerBar from '../components/offline/PlayerBar';

const CONTENT_ICONS: Record<ContentType, keyof typeof Ionicons.glyphMap> = {
    all: 'apps-outline',
    music: 'musical-notes-outline',
    youtube: 'logo-youtube',
    movies: 'film-outline',
};

export default function HomeScreen() {
    const [username, setUsername] = useState('');
    const [isAuthenticated, setIsAuthenticated] = useState(false);
    const [showProfileMenu, setShowProfileMenu] = useState(false);
    const [roomName, setRoomName] = useState('');
    const [activeRooms, setActiveRooms] = useState<RoomInfo[]>([]);
    const [refreshing, setRefreshing] = useState(false);
    const [optionsOpen, setOptionsOpen] = useState(false);
    const [inviteCode, setInviteCode] = useState('');
    const [joiningByCode, setJoiningByCode] = useState(false);
    const [genreFilter, setGenreFilter] = useState('any');
    const [contentFilter, setContentFilter] = useState<ContentType | 'any'>('any');
    const router = useRouter();
    const connection = useConnection();
    const offline = isOffline(connection);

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
        await AsyncStorage.multiRemove(['authToken', 'userId', 'username', 'isGuest']);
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

    // No settings = the original room (public, shared queue, one DJ)
    const handleCreateRoom = async (name: string = roomName, settings?: RoomSettings) => {
        if (!username.trim()) return alert('Please enter a username or login');
        if (!name.trim()) return alert('Please enter a room name');
        setOptionsOpen(false);

        // Make sure we're connected under the right identity (guest name included)
        await initializeSocket(username.trim());

        // Generate random room ID
        const roomId = 'room-' + Math.random().toString(36).substring(7);

        // Register/Create Room on Server
        registry.createRoom(roomId, name.trim(), settings);
        setRoomName('');

        // Navigate
        router.push({
            pathname: "/room/[id]",
            params: { id: roomId, username }
        });
    };

    const handleJoinByCode = async () => {
        if (!username.trim()) return alert('Please enter a username or login');
        if (!inviteCode.trim()) return;
        setJoiningByCode(true);
        try {
            const room = await lookupInviteCode(inviteCode);
            await AsyncStorage.setItem(roomCodeKey(room.roomId), room.code);
            setInviteCode('');
            await handleJoinRoom(room.roomId);
        } catch (e: any) {
            alert(e?.message || 'No room with that code');
        } finally {
            setJoiningByCode(false);
        }
    };

    const shownRooms = activeRooms.filter(r =>
        (genreFilter === 'any' || r.genre === genreFilter)
        && (contentFilter === 'any' || (r.content || 'all') === contentFilter));
    // Genres offered as filters: the ones some listed room has
    const listedGenres = GENRES.filter(g => g.id !== 'any' && activeRooms.some(r => r.genre === g.id));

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
            <View className="flex-row items-center flex-1 mr-2">
                <View style={{ width: 6, alignSelf: 'stretch', borderRadius: 3, marginRight: 10, backgroundColor: paletteById(item.theme?.palette).primary }} />
                <View className="flex-1">
                    <Text className="text-white font-bold text-lg" numberOfLines={1}>{item.name}</Text>
                    <View className="flex-row items-center mt-0.5 flex-wrap">
                        <Ionicons name="people" size={12} color="#9CA3AF" />
                        <Text className="text-gray-400 text-xs ml-1 mr-3">{item.users?.length || 0} listening</Text>
                        {item.content && item.content !== 'all' && (
                            <View className="flex-row items-center mr-3">
                                <Ionicons name={CONTENT_ICONS[item.content]} size={12} color="#9CA3AF" />
                                <Text className="text-gray-400 text-xs ml-1">{CONTENT_OPTIONS.find(c => c.id === item.content)?.label}</Text>
                            </View>
                        )}
                        {item.genre && item.genre !== 'any' && (
                            <View className="bg-gray-800 rounded-full px-2 py-0.5">
                                <Text className="text-gray-300 text-[10px] font-bold">{genreLabel(item.genre)}</Text>
                            </View>
                        )}
                    </View>
                </View>
            </View>
            <View className="bg-primary/20 px-3 py-1 rounded-full">
                <Text className="text-primary text-xs font-bold">Join</Text>
            </View>
        </TouchableOpacity>
    );

    // Server unreachable (or no internet): the app is the phone's music library
    if (offline && Platform.OS !== 'web') {
        return (
            <SafeAreaView className="flex-1 bg-dark pt-4">
                <MyMusic />
                <StatusBar style="light" />
            </SafeAreaView>
        );
    }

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
                    {Platform.OS !== 'web' && (
                        <TouchableOpacity
                            onPress={() => router.push('/downloads')}
                            className="flex-row items-center bg-surface border border-gray-700 px-3 py-1.5 rounded-full mt-3"
                            accessibilityLabel="My music"
                        >
                            <Ionicons name="musical-notes-outline" size={14} color="#ccc" />
                            <Text className="text-gray-300 text-xs font-bold ml-1">My music</Text>
                        </TouchableOpacity>
                    )}
                </View>

                {offline ? <OfflinePanel connection={connection} /> : (<>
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
                            className={`bg-surface border border-gray-700 px-3 rounded-xl justify-center items-center ${!username ? 'opacity-50' : ''}`}
                            onPress={() => setOptionsOpen(true)}
                            disabled={!username}
                            accessibilityLabel="Create with options"
                        >
                            <Ionicons name="options-outline" size={22} color="white" />
                        </TouchableOpacity>
                        <TouchableOpacity
                            className={`bg-primary px-4 rounded-xl justify-center items-center ${(!username || !roomName) ? 'opacity-50' : ''}`}
                            onPress={() => handleCreateRoom()}
                            disabled={!username || !roomName}
                            accessibilityLabel="Create room"
                        >
                            <Ionicons name="add" size={24} color="white" />
                        </TouchableOpacity>
                    </View>
                    <View className="flex-row gap-2 mt-2">
                        <TextInput
                            className="flex-1 bg-surface text-white p-3 rounded-xl border border-gray-700 focus:border-primary"
                            placeholder="Have an invite code?"
                            placeholderTextColor="#666"
                            autoCapitalize="characters"
                            value={inviteCode}
                            onChangeText={setInviteCode}
                            onSubmitEditing={handleJoinByCode}
                            maxLength={12}
                        />
                        <TouchableOpacity
                            className={`bg-gray-800 px-4 rounded-xl justify-center items-center ${(!inviteCode.trim() || joiningByCode) ? 'opacity-50' : ''}`}
                            onPress={handleJoinByCode}
                            disabled={!inviteCode.trim() || joiningByCode}
                        >
                            <Text className="text-white font-bold">Join</Text>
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

                    {activeRooms.length > 0 && (
                        <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            className="mb-3 grow-0 shrink-0"
                            contentContainerStyle={{ alignItems: 'center' }}
                        >
                            {(['any', ...CONTENT_OPTIONS.map(c => c.id)] as (ContentType | 'any')[]).map(id => (
                                <TouchableOpacity
                                    key={`c-${id}`}
                                    onPress={() => setContentFilter(id)}
                                    className={`px-3 py-1 rounded-full mr-2 border items-center justify-center ${contentFilter === id ? 'bg-primary border-primary' : 'border-gray-700'}`}
                                >
                                    <Text className={`text-xs font-bold ${contentFilter === id ? 'text-white' : 'text-gray-400'}`}>
                                        {id === 'any' ? 'All rooms' : CONTENT_OPTIONS.find(c => c.id === id)?.label}
                                    </Text>
                                </TouchableOpacity>
                            ))}
                            {listedGenres.length > 0 && <View className="w-px self-stretch bg-gray-700 mx-1" />}
                            {listedGenres.map(g => (
                                <TouchableOpacity
                                    key={`g-${g.id}`}
                                    onPress={() => setGenreFilter(genreFilter === g.id ? 'any' : g.id)}
                                    className={`px-3 py-1 rounded-full ml-1 mr-1 border items-center justify-center ${genreFilter === g.id ? 'bg-primary border-primary' : 'border-gray-700'}`}
                                >
                                    <Text className={`text-xs font-bold ${genreFilter === g.id ? 'text-white' : 'text-gray-400'}`}>{g.label}</Text>
                                </TouchableOpacity>
                            ))}
                        </ScrollView>
                    )}
                    {activeRooms.length === 0 ? (
                        <View className="flex-1 justify-center items-center opacity-50">
                            <Ionicons name="globe-outline" size={64} color="#666" />
                            <Text className="text-gray-500 mt-4 text-center">No active rooms found.{'\n'}Be the first to create one!</Text>
                        </View>
                    ) : (
                        <FlatList
                            data={shownRooms}
                            ListEmptyComponent={<Text className="text-gray-500 text-center mt-6">No rooms match these filters.</Text>}
                            keyExtractor={item => item.roomId}
                            renderItem={renderRoomItem}
                            refreshControl={
                                <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#E11D48" />
                            }
                        />
                    )}
                </View>

                </>)}

                <StatusBar style="light" />
            </KeyboardAvoidingView>
            {/* Music started offline keeps playing when the server comes back */}
            <PlayerBar />
            {optionsOpen && (
                <RoomOptionsModal
                    visible
                    title="New room"
                    submitLabel="Create"
                    initialName={roomName}
                    onSubmit={(name, settings) => handleCreateRoom(name, settings)}
                    onClose={() => setOptionsOpen(false)}
                />
            )}
        </SafeAreaView>
    );
}
