import Peer, { DataConnection } from 'peerjs';
import { clock } from '../sync/Clock';

export type MessageType = 'chat' | 'video_update' | 'queue_update' | 'request_dj' | 'intro' | 'user_list';

export interface WebRTCMessage {
    type: MessageType;
    senderId: string;
    payload: any;
    timestamp: number;
}

export interface PeerUser {
    id: string; // Peer ID
    username: string;
    isHost: boolean;
    color?: string; // For UI
}

export type WebRTCEventListener = (type: MessageType, payload: any, senderId: string) => void;

class WebRTCManager {
    private peer: Peer | null = null;
    private connections: DataConnection[] = []; // For Host: list of clients. For Client: list containing Host connection.
    private hostConnection: DataConnection | null = null;

    private listeners: WebRTCEventListener[] = [];

    public myId: string = '';
    public isHost: boolean = false;
    public username: string = 'Anonymous';

    // Track connected users (Host maintains this source of truth)
    public connectedUsers: PeerUser[] = [];

    // Initialize Peer
    // If roomId is provided, we try to open it (Host) or connect to it (Client)
    public async init(roomId: string, username: string): Promise<{ success: boolean; isHost: boolean; error?: string }> {
        this.username = username;

        return new Promise((resolve) => {
            // 1. Try to be the Host first (claim roomId)
            // Note: In PeerJS, you can't easily check validity without trying.
            // A pattern is: try to OPEN with ID. If taken, try to connect TO it.

            console.log('[WebRTC] Attempting to be Host for room:', roomId);
            const hostPeer = new Peer(roomId, {
                debug: 2,
                config: {
                    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
                }
            });

            hostPeer.on('open', (id) => {
                console.log('[WebRTC] Opened as HOST:', id);
                this.peer = hostPeer;
                this.myId = id;
                this.isHost = true;
                this.setupHostGenerics();
                this.connectedUsers = [{ id: this.myId, username: this.username, isHost: true }];
                resolve({ success: true, isHost: true });
            });

            hostPeer.on('error', (err: any) => {
                if (err.type === 'unavailable-id') {
                    // ID taken -> Host exists -> We become a Client
                    console.log('[WebRTC] Room ID taken, joining as Client');

                    // Cleanup failed host peer
                    hostPeer.destroy();

                    // Create Client Peer (random ID)
                    this.createClientPeer(roomId).then(resolve);
                } else {
                    console.error('[WebRTC] Host Peer Error:', err);
                    resolve({ success: false, isHost: false, error: err.message });
                }
            });
        });
    }

    private createClientPeer(hostId: string): Promise<{ success: boolean; isHost: boolean; error?: string }> {
        return new Promise((resolve) => {
            const clientPeer = new Peer({
                debug: 2,
                config: {
                    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
                }
            });

            clientPeer.on('open', (id) => {
                console.log('[WebRTC] Opened as CLIENT:', id);
                this.peer = clientPeer;
                this.myId = id;
                this.isHost = false;

                // Connect to Host
                this.connectToHost(hostId);
                resolve({ success: true, isHost: false });
            });

            clientPeer.on('error', (err) => {
                console.error('[WebRTC] Client Peer Error:', err);
                resolve({ success: false, isHost: false, error: err.message });
            });
        });
    }

    private connectToHost(hostId: string) {
        if (!this.peer) return;
        const conn = this.peer.connect(hostId);

        conn.on('open', () => {
            console.log('[WebRTC] Connected to Host:', hostId);
            this.hostConnection = conn;
            this.connections.push(conn);

            // Send Intro
            this.sendMessage('intro', { username: this.username });

            this.setupDataListeners(conn);
        });

        conn.on('close', () => {
            console.log('[WebRTC] Disconnected from Host');
            this.hostConnection = null;
            // TODO: handle reconnection or close
        });
    }

    private setupHostGenerics() {
        if (!this.peer) return;

        this.peer.on('connection', (conn) => {
            console.log('[WebRTC] Incoming connection from:', conn.peer);
            this.connections.push(conn);

            this.setupDataListeners(conn);

            conn.on('close', () => {
                console.log('[WebRTC] Peer disconnected:', conn.peer);
                this.connections = this.connections.filter(c => c.peer !== conn.peer);
                this.connectedUsers = this.connectedUsers.filter(u => u.id !== conn.peer);
                this.broadcast('user_list', this.connectedUsers);
            });
        });
    }

    private setupDataListeners(conn: DataConnection) {
        conn.on('data', (data: any) => {
            const msg = data as WebRTCMessage;
            this.handleMessage(msg, conn);

            // Notify react listeners
            this.listeners.forEach(cb => cb(msg.type, msg.payload, msg.senderId));
        });
    }

    private handleMessage(msg: WebRTCMessage, conn: DataConnection) {
        // Core Logic for State Management
        if (this.isHost) {
            // HOST Logic
            if (msg.type === 'intro') {
                const newUser = { id: msg.senderId, username: msg.payload.username, isHost: false };
                if (!this.connectedUsers.find(u => u.id === newUser.id)) {
                    this.connectedUsers.push(newUser);
                    // Broadcast updated list
                    this.broadcast('user_list', this.connectedUsers);
                }
            }
            else if (msg.type === 'chat') {
                // Re-broadcast chat to everyone
                this.broadcast('chat', msg.payload);
            }
            // For other requests (like 'request_dj'), wait for React to handle and decide
        } else {
            // CLIENT Logic
            // Mostly just consuming updates
            if (msg.type === 'user_list') {
                this.connectedUsers = msg.payload;
            }
        }
    }

    public sendMessage(type: MessageType, payload: any) {
        const msg: WebRTCMessage = {
            type,
            senderId: this.myId,
            payload,
            timestamp: Date.now()
        };

        if (this.isHost) {
            // Host sending message = Broadcast (usually)
            // But if it's a request to self? No, usually internal state update + broadcast.
            // Only 'broadcast' triggers the send.
            console.warn('[WebRTC] Host calling sendMessage is likely wrong. Use broadcast() for state updates.');
        } else {
            // Client sending to Host
            if (this.hostConnection && this.hostConnection.open) {
                this.hostConnection.send(msg);
            }
        }
    }

    public broadcast(type: MessageType, payload: any) {
        if (!this.isHost) return;

        const msg: WebRTCMessage = {
            type,
            senderId: this.myId,
            payload,
            timestamp: Date.now()
        };

        // Send to all clients
        this.connections.forEach(conn => {
            if (conn.open) conn.send(msg);
        });

        // Loopback for local UI (Host needs to see their own messages too?)
        // Actually, React usually updates local state optimistically or listens to this.
        // Let's fire the listener for consistency.
        this.listeners.forEach(cb => cb(type, payload, this.myId));
    }

    public sendToPeer(peerId: string, type: MessageType, payload: any) {
        if (!this.isHost) return;

        const msg: WebRTCMessage = {
            type,
            senderId: this.myId,
            payload,
            timestamp: Date.now()
        };

        const conn = this.connections.find(c => c.peer === peerId);
        if (conn && conn.open) {
            conn.send(msg);
        } else {
            console.warn('[WebRTC] Cannot send to peer, connection not found or closed:', peerId);
        }
    }

    public onMessage(callback: WebRTCEventListener) {
        this.listeners.push(callback);
        return () => {
            this.listeners = this.listeners.filter(cb => cb !== callback);
        };
    }

    public async promoteToHost(roomId: string): Promise<boolean> {
        console.log('[WebRTC] Promoting to Host...');

        // 1. Cleanup existing client connection
        this.cleanup();

        // 2. Try to claim the Room ID
        // We use a small delay to ensure the previous host's ID is released by PeerJS server
        await new Promise(r => setTimeout(r, 1000));

        try {
            const res = await this.init(roomId, this.username);
            return res.isHost;
        } catch (e) {
            console.error('[WebRTC] Promotion failed:', e);
            return false;
        }
    }

    public cleanup() {
        this.peer?.destroy();
        this.peer = null;
        this.connections = [];
        this.hostConnection = null;
        this.connectedUsers = [];
        this.isHost = false;
        // this.myId = ''; // Keep ID? No, init resets it.
    }
}

export const webrtc = new WebRTCManager();
