import React, { useEffect, useState, useRef } from 'react';
import { View, Text, SafeAreaView, ScrollView, TouchableOpacity, TextInput, KeyboardAvoidingView, Platform, FlatList, useWindowDimensions } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useWebRTC } from '../../systems/webrtc/useWebRTC';
import { webrtc } from '../../systems/webrtc/WebRTCManager';
import { clock } from '../../systems/sync/Clock';
import { useSyncPlayer } from '../../systems/sync/useSyncPlayer';
import MusicPlayer from '../../components/MusicPlayer';
import { Ionicons } from '@expo/vector-icons';

interface RoomState {
    currentVideo: {
        videoId: string;
        startTime: number;
        paused: boolean;
    } | null;
    djId: string;
    queue: string[];
}

export default function Room() {
    const { id, username } = useLocalSearchParams();
    const router = useRouter();

    // WebRTC Hook
    const { connected, isHost, chatMessages, sendMessage, lastMessage } = useWebRTC(id as string, username as string);

    const [roomState, setRoomState] = useState<RoomState>({
        currentVideo: null,
        djId: '',
        queue: []
    });

    // Determine effective DJ (Host is always DJ in this V1 simplified model, or logic can be added)
    // For now: Host = DJ.
    const isDJ = isHost;

    // Local State
    const [videoIdInput, setVideoIdInput] = useState('');
    const [chatInput, setChatInput] = useState('');
    const flatListRef = useRef<FlatList>(null);
    const scrollViewRef = useRef<ScrollView>(null);

    // Sync System Linkage
    // We need to drive useSyncPlayer with roomState
    const { playerRef, onReady, onChangeState, isReady } = useSyncPlayer(
        roomState.currentVideo,
        isDJ,
        id as string
    );

    // Initial Host Setup
    useEffect(() => {
        if (isHost) {
            // Initialize room state
            setRoomState(prev => ({ ...prev, djId: webrtc.myId }));
        }
    }, [isHost]);

    // Message Handling (Queue, Video Updates)
    useEffect(() => {
        if (!lastMessage) return;

        const { type, payload, senderId } = lastMessage;

        if (type === 'video_update') {
            setRoomState(prev => ({
                ...prev,
                currentVideo: payload
            }));
        } else if (type === 'queue_update') {
            setRoomState(prev => ({
                ...prev,
                queue: payload
            }));
        }
        else if (type === 'request_dj') {
            // Handled by Host logic if we add DJ passing.
        }
        // Host Logic: Sync new user
        else if (isHost && type === 'intro') {
            console.log('[Room] New user joined:', senderId, 'Syncing state...');
            if (roomState.currentVideo) {
                webrtc.sendToPeer(senderId, 'video_update', roomState.currentVideo);
            }
            if (roomState.queue.length > 0) {
                webrtc.sendToPeer(senderId, 'queue_update', roomState.queue);
            }
        }

    }, [lastMessage]);

    // Host Logic: Broadcast State Changes
    // When Host changes video, we broadcast 'video_update'
    const broadcastVideoState = (newState: any) => {
        if (isHost) {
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
                            <Text className="text-gray-400 text-xs">{connected ? (isHost ? 'Host Mode' : 'Client Mode') : 'Connecting...'}</Text>
                        </View>
                    </View>
                    <TouchableOpacity
                        className="bg-surface px-4 py-2 rounded-full border border-gray-700"
                        onPress={() => router.replace('/')}
                    >
                        <Text className="text-white font-bold text-xs">Leave</Text>
                    </TouchableOpacity>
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
