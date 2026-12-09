import { socket } from '../../services/socket';
import type { ContentType, RoomSettings, RoomTheme } from '../room/settings';

export interface RoomInfo {
    roomId: string;
    name: string;
    style?: string;
    users?: string[];
    usernames?: Record<string, string>;
    nowPlaying?: string | null;
    content?: ContentType;
    genre?: string;
    theme?: RoomTheme;
    updatedAt?: number;
}

type RoomListListener = (rooms: RoomInfo[]) => void;

class RoomRegistryManager {
    // We strictly use the shared socket instance
    private listeners: RoomListListener[] = [];
    private rooms: RoomInfo[] = [];

    constructor() {
        this.setupListeners();
    }

    private setupListeners() {
        // We attach listeners to the shared socket
        // Note: we should avoid duplicating listeners if HMR happens, 
        // but for now simple attach is better than detached state.

        socket.on('room_list_update', (rooms: RoomInfo[]) => {
            console.log('[Registry] Received room list:', rooms.length);
            this.rooms = rooms;
            this.listeners.forEach(cb => cb(rooms));
        });
    }

    public connect() {
        // Just ensure shared socket is connecting
        if (!socket.connected) socket.connect();
    }

    public createRoom(roomId: string, name: string, settings?: RoomSettings) {
        if (!socket.connected) socket.connect();
        // Server event is 'register_room' (mapped to handleCreateRoom)
        socket.emit('register_room', { roomId, name, style: 'default', settings });
    }

    // Helper for explicit join if needed, though room navigation usually handles connection
    public requestRooms() {
        if (!socket.connected) socket.connect();
        socket.emit('request_rooms');
    }

    public subscribe(callback: RoomListListener) {
        this.listeners.push(callback);
        // Immediate callback with current state
        callback(this.rooms);

        return () => {
            this.listeners = this.listeners.filter(cb => cb !== callback);
        };
    }

    public disconnect() {
        // We do NOT disconnect the shared socket here, as it might be used by other components.
        // We just clear internal state if needed.
    }
}

export const registry = new RoomRegistryManager();
