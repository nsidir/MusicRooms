import React, { useEffect, useState, useRef } from 'react';
import { View, Text, SafeAreaView, ScrollView, TouchableOpacity, TextInput, KeyboardAvoidingView, Platform, FlatList, useWindowDimensions, Alert } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useWebRTC } from '../../systems/webrtc/useWebRTC';
import { webrtc } from '../../systems/webrtc/WebRTCManager';
import { clock } from '../../systems/sync/Clock';
import { useSyncPlayer } from '../../systems/sync/useSyncPlayer';
import MusicPlayer from '../../components/MusicPlayer';
import { Ionicons } from '@expo/vector-icons';
import { registry } from '../../systems/registry/RegistryManager';
import { socket } from '../../services/socket';

interface RoomState {
    currentVideo: {
        videoId: string;
        startTime: number;
        paused: boolean;
    } | null;
    djId: string;
    ownerId?: string;
    hostId?: string;
    queue: string[];
}

export default function Room() {
    const { id, username } = useLocalSearchParams();
    const router = useRouter();

    // WebRTC Hook
    const { connected, chatMessages, sendMessage, lastMessage } = useWebRTC(id as string, username as string);

    // We strictly use roomState for roles. 'isHost' local state is removed/deprecated.
    const [userId, setUserId] = useState<string | null>(null);

    const [roomState, setRoomState] = useState<RoomState>({
        currentVideo: null,
        djId: '',
        ownerId: '',
        queue: []
    });

    // Derived Roles
    // const currentUserId = (socket as any).auth?.userId; // Flaky
    const isDJ = !!(userId && roomState.djId === userId);
    const isOwner = !!(userId && roomState.ownerId === userId);

    // Local State
    const [videoIdInput, setVideoIdInput] = useState('');
    const [chatInput, setChatInput] = useState('');
    const flatListRef = useRef<FlatList>(null);
    const scrollViewRef = useRef<ScrollView>(null);

    // Sync System Linkage
    const { playerRef, onReady, onChangeState, isReady } = useSyncPlayer(
        roomState.currentVideo,
        isDJ,
        id as string
    );

    // --- Initialization ---
    useEffect(() => {
        const setupIdentity = async () => {
            // Reliable ID fetch
            const storedId = (socket as any).auth?.userId || await import('@react-native-async-storage/async-storage').then(m => m.default.getItem('userId'));
            console.log('[Room] My User ID:', storedId);
            setUserId(storedId);

            // Join Room on Socket
            if (socket.connected && username) {
                socket.emit('join_room', { roomId: id, username });
            } else {
                socket.on('connect', () => {
                    socket.emit('join_room', { roomId: id, username });
                });
            }
        };
        setupIdentity();

        // Listen for Server Room State (Source of Truth)
        socket.on('room_state', (state: RoomState) => {
            console.log('[Room] State Update. DJ:', state.djId, 'Owner:', state.ownerId);
            setRoomState(prev => ({ ...prev, ...state }));
        });

        socket.on('room_closed', () => {
            Alert.alert('Room Closed', 'The owner has closed this room.');
            router.replace('/');
        });

        // REMOVED 'role_update' listener. We rely on room_state.

        // Listen for DJ Requests (as Host)
        socket.on('dj_request', ({ requesterId }) => {
            Alert.alert(
                'DJ Request',
                'A user wants to be the DJ.',
                [
                    { text: 'Deny', onPress: () => socket.emit('deny_dj', { targetSocketId: requesterId, roomId: id }), style: 'cancel' },
                    { text: 'Approve', onPress: () => socket.emit('approve_dj', { targetSocketId: requesterId, roomId: id }) }
                ]
            );
        });

        socket.on('dj_denied', () => {
            Alert.alert('Request Denied', 'The host denied your request to be DJ.');
        });

        return () => {
            socket.off('role_update');
            socket.off('dj_request');
            socket.off('dj_denied');
            socket.off('room_closed');
        };
    }, []);

    const handleDeleteRoom = () => {
        Alert.alert(
            'Delete Room',
            'Are you sure you want to close this room? Everyone will be disconnected.',
            [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Delete', style: 'destructive', onPress: () => socket.emit('delete_room', { roomId: id }) }
            ]
        );
    };

    const handleRequestDj = () => {
        socket.emit('request_dj', { roomId: id });
        Alert.alert('Request Sent', 'Waiting for host approval...');
    };

    // Message Handling (Queue, Video Updates)
    useEffect(() => {
        if (!lastMessage) return;

        const { type, payload, senderId } = lastMessage;

        if (type === 'video_update') {
            setRoomState(prev => ({ ...prev, currentVideo: payload }));
        } else if (type === 'queue_update') {
            setRoomState(prev => ({ ...prev, queue: payload }));
        }
        // 'room_state' is handled via socket.on, not WebRTC messages.

        else if (type === 'request_dj') {
            // Handled by Host logic via socket now
        }

        // Host Logic: Sync new user
        else if (isDJ && type === 'intro') {
            console.log('[Room] New user joined:', senderId, 'Syncing state...');
            if (roomState.currentVideo) {
                webrtc.sendToPeer(senderId, 'video_update', roomState.currentVideo);
            }
            if (roomState.queue.length > 0) {
                webrtc.sendToPeer(senderId, 'queue_update', roomState.queue);
            }
        }

    }, [lastMessage, isDJ]); // Added isDJ dep

    // Host Logic: Broadcast State Changes
    const broadcastVideoState = (newState: any) => {
        if (isDJ) {
            setRoomState(prev => {
                const updated = { ...prev, currentVideo: newState };
                webrtc.broadcast('video_update', updated.currentVideo);
                return updated;
            });
        }
    };

    const handlePlayVideo = () => {
        let vId = videoIdInput.trim();
        // Extract ID
        if (vId.includes('v=')) vId = vId.split('v=')[1].split('&')[0];
        else if (vId.includes('youtu.be/')) vId = vId.split('youtu.be/')[1].split('?')[0];

        if (!vId) return;

        // Host updates local state + Broadcasts
        const newVideoState = {
            videoId: vId,
            startTime: clock.now(),
            paused: false
        };

        broadcastVideoState(newVideoState);
        setVideoIdInput('');
    };

    const handleSendMessage = () => {
        if (!chatInput.trim()) return;
        sendMessage(chatInput);
        setChatInput('');
        setTimeout(() => flatListRef.current?.scrollToEnd(), 100);
    };

    const isWeb = Platform.OS === 'web';
    const Container = isWeb ? View : SafeAreaView;
    const Wrapper = isWeb ? View : KeyboardAvoidingView;
    const wrapperProps = isWeb ? { style: { flex: 1 } } : { behavior: 'padding', style: { flex: 1 } };
    const { width } = useWindowDimensions();
    const isDesktop = width > 600;

    const renderPlayerSection = () => (
        <View className={isDesktop ? "flex-[2]" : "w-full mb-4"}>
            <View className="mb-4">
                {/* Persistent DJ Header */}
                <View className="flex-row justify-between items-center mb-2 px-1">
                    <View className="flex-row items-center">
                        <Ionicons name="headset" size={20} color={isDJ ? "#E11D48" : "#9CA3AF"} />
                        <Text className="text-gray-300 ml-2 font-medium">
                            Role: <Text className={isDJ ? "text-primary font-bold" : "text-white"}>
                                {isDJ ? "Host (You)" : (connected ? "Connected" : "Connecting...")}
                            </Text>
                        </Text>
                    </View>
                    {!isDJ && connected && (
                        <TouchableOpacity
                            onPress={handleRequestDj}
                            className="bg-gray-800 px-3 py-1 rounded-full border border-gray-600"
                        >
                            <Text className="text-xs text-gray-300">Request DJ</Text>
                        </TouchableOpacity>
                    )}
                </View>

                {roomState.currentVideo ? (
                    <MusicPlayer
                        videoState={roomState.currentVideo}
                        isDJ={isDJ}
                        roomId={id as string}
                        playerRef={playerRef}
                        onReady={onReady}
                        onChangeState={onChangeState}
                    />
                ) : (
                    <View className="w-full aspect-video bg-surface rounded-2xl justify-center items-center border border-gray-800">
                        <Ionicons name="musical-notes" size={48} color="#333" />
                        <Text className="text-gray-500 mt-2 font-medium">No music playing</Text>
                        {isDJ ? (
                            <Text className="text-primary mt-1 text-sm">Add a song to start!</Text>
                        ) : (
                            <Text className="text-gray-600 text-xs mt-1">Waiting for Host...</Text>
                        )}
                    </View>
                )}
            </View>

            {isDJ && (
                <View className="mb-4">
                    <View className="flex-row">
                        <TextInput
                            className={`flex-1 bg-surface text-white p-3 rounded-l-xl border border-gray-700 border-r-0 ${isWeb ? 'outline-none' : ''}`}
                            placeholder="YouTube Video ID or URL"
                            placeholderTextColor="#666"
                            value={videoIdInput}
                            onChangeText={setVideoIdInput}
                            autoCapitalize="none"
                        />
                        <TouchableOpacity
                            className="bg-primary px-4 justify-center rounded-r-xl"
                            onPress={handlePlayVideo}
                        >
                            <Text className="text-white font-bold">Play</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            )}
        </View>
    );

    const renderChatInput = () => (
        <View className="flex-row p-2 bg-dark/30 border-t border-gray-700">
            <TextInput
                className={`flex-1 bg-dark text-white p-2 rounded-xl border border-gray-700 mr-2 ${isWeb ? 'outline-none' : ''}`}
                placeholder="Say something..."
                placeholderTextColor="#666"
                value={chatInput}
                onChangeText={setChatInput}
                onSubmitEditing={handleSendMessage}
            />
            <TouchableOpacity
                className="bg-gray-700 w-10 h-10 rounded-full items-center justify-center"
                onPress={handleSendMessage}
            >
                <Ionicons name="send" size={18} color="white" />
            </TouchableOpacity>
        </View>
    );

    return (
        <Container className="flex-1 bg-dark">
            <View className="flex-1 p-4" style={isWeb && isDesktop ? { height: '100vh', maxHeight: '100vh' } as any : { flex: 1 }}>

                {/* Global Header */}
                <View className="flex-row justify-between items-center mb-4">
                    <View>
                        <Text className="text-white text-xl font-bold">Room: {id}</Text>
                        <View className="flex-row items-center">
                            <View className={`w-2 h-2 rounded-full mr-2 ${connected ? 'bg-green-500' : 'bg-red-500'}`} />
                            <Text className="text-gray-400 text-xs">{connected ? (isDJ ? 'Host Mode' : 'Client Mode') : 'Connecting...'}</Text>
                        </View>
                    </View>
                    <View className="flex-row gap-2">
                        {/* Owner Controls */}
                        {isOwner && (
                            <TouchableOpacity
                                className="bg-rose-600 px-4 py-2 rounded-full border border-rose-400"
                                onPress={handleDeleteRoom}
                            >
                                <Text className="text-white font-bold text-xs">Close Room</Text>
                            </TouchableOpacity>
                        )}
                        <TouchableOpacity
                            className="bg-surface px-4 py-2 rounded-full border border-gray-700"
                            onPress={() => router.replace('/')}
                        >
                            <Text className="text-white font-bold text-xs">Leave</Text>
                        </TouchableOpacity>
                    </View>
                </View>

                <Wrapper {...(wrapperProps as any)}>
                    {isDesktop ? (
                        <View className="flex-1 flex-row gap-4 h-full">
                            {renderPlayerSection()}
                            <View className="flex-1 h-full">
                                <View className="flex-1 bg-surface rounded-2xl border border-gray-800 overflow-hidden shadow-lg h-full">
                                    <FlatList
                                        ref={flatListRef}
                                        data={chatMessages}
                                        keyExtractor={item => item.id}
                                        className="flex-1 p-2"
                                        renderItem={({ item }) => (
                                            <View className={`mb-2 p-2 rounded-lg max-w-[80%] ${item.sender === username ? 'self-end bg-primary/20' : 'self-start bg-dark'}`}>
                                                {item.sender !== username && <Text className="text-primary text-xs font-bold mb-1">{item.sender}</Text>}
                                                <Text className="text-white">{item.text}</Text>
                                            </View>
                                        )}
                                    />
                                    {renderChatInput()}
                                </View>
                            </View>
                        </View>
                    ) : (
                        <View className="flex-1">
                            <View className="flex-1 bg-surface rounded-2xl border border-gray-800 overflow-hidden">
                                <FlatList
                                    ref={flatListRef}
                                    data={chatMessages}
                                    keyExtractor={item => item.id}
                                    className="flex-1 p-2"
                                    ListHeaderComponent={
                                        <View className="mb-4">
                                            {renderPlayerSection()}
                                        </View>
                                    }
                                    renderItem={({ item }) => (
                                        <View className={`mb-2 p-2 rounded-lg max-w-[80%] ${item.sender === username ? 'self-end bg-primary/20' : 'self-start bg-dark'}`}>
                                            {item.sender !== username && <Text className="text-primary text-xs font-bold mb-1">{item.sender}</Text>}
                                            <Text className="text-white">{item.text}</Text>
                                        </View>
                                    )}
                                />
                                {renderChatInput()}
                            </View>
                        </View>
                    )}
                </Wrapper>
            </View>
        </Container>
    );
}
