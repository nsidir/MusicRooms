import { useEffect, useState, useCallback } from 'react';
import { webrtc, MessageType, PeerUser } from './WebRTCManager';

export interface ChatMessage {
    id: string;
    sender: string;
    text: string;
    timestamp: number;
}

export const useWebRTC = (roomId: string, username: string) => {
    const [connected, setConnected] = useState(false);
    const [isHost, setIsHost] = useState(false);
    const [users, setUsers] = useState<PeerUser[]>([]);
    const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);

    // Generic state storage for other components to access
    const [lastMessage, setLastMessage] = useState<{ type: MessageType, payload: any, senderId: string } | null>(null);

    useEffect(() => {
        if (!roomId || !username) return;

        const init = async () => {
            const result = await webrtc.init(roomId, username);
            if (result.success) {
                setConnected(true);
                setIsHost(result.isHost);
                setUsers(webrtc.connectedUsers);
            } else {
                console.error('Failed to init WebRTC:', result.error);
            }
        };

        init();

        const cleanupListener = webrtc.onMessage((type, payload, senderId) => {
            setLastMessage({ type, payload, senderId });

            if (type === 'chat') {
                console.log('[useWebRTC] Received chat:', payload.text, 'Sender:', payload.sender);
                setChatMessages(prev => {
                    // Prevent duplicates by ID check if possible, though ID is random
                    // But if sender sends twice, IDs differ.
                    // If network echoes twice, IDs match.
                    if (prev.some(m => m.id === payload.id || (m.timestamp === payload.timestamp && m.sender === payload.sender && m.text === payload.text))) {
                        console.warn('[useWebRTC] Duplicate chat detected, ignoring:', payload.text);
                        return prev;
                    }
                    return [...prev, {
                        id: Date.now().toString() + Math.random(), // This generates NEW ID locally! ERROR SOURCE? 
                        // Payload SHOULD contain the ID if we want consistency.
                        // But current payload is {sender, text, timestamp}. No ID from sender.
                        // So specific "id" is local.
                        // We should TRUST payload timestamp/sender combo as unique key for deduping.

                        // FIX: Use payload unique info for ID if possible, or keep local but dedupe based on content/time.
                        sender: payload.sender,
                        text: payload.text,
                        timestamp: payload.timestamp
                    }];
                });
            } else if (type === 'user_list') {
                setUsers(payload);
            }
        });

        return () => {
            cleanupListener();
            webrtc.cleanup();
            setConnected(false);
        };
    }, [roomId, username]);

    const sendMessage = useCallback((text: string) => {
        const payload = { sender: username, text, timestamp: Date.now() };
        if (webrtc.isHost) {
            webrtc.broadcast('chat', payload);
        } else {
            webrtc.sendMessage('chat', payload);
        }
        // Optimistic update for sender? 
        // No, 'broadcast' loopback handles it for Host. 
        // Client needs to add it locally OR wait for echo. 
        // Let's add locally for responsiveness if we trust network.
        // Actually, let's wait for echo to ensure consistency in this simple version.
    }, [username]);

    return {
        connected,
        isHost,
        users,
        chatMessages,
        sendMessage,
        lastMessage, // Exposed for specific handlers (video, queue)
        webrtc // Exposed for direct access if needed
    };
};
