import io from 'socket.io-client';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

// On web, the server runs on the same machine that serves the page — derive it.
// On native (physical device / emulator), set your machine's LAN IP here.
const NATIVE_SERVER_IP = '172.31.224.211';
const SERVER_PORT = 3000;

export const SERVER_URL =
    Platform.OS === 'web' && typeof window !== 'undefined'
        ? `http://${window.location.hostname}:${SERVER_PORT}`
        : `http://${NATIVE_SERVER_IP}:${SERVER_PORT}`;

export const socket = io(SERVER_URL, {
    autoConnect: false,
    reconnection: true,
    reconnectionDelay: 500,
    reconnectionDelayMax: 5000,
});

// Connect (or reconnect) with the freshest stored identity.
// If the socket is already connected under the same user, this is a no-op.
export const initializeSocket = async (guestUsername?: string) => {
    try {
        const storedToken = await AsyncStorage.getItem('authToken');
        const storedUserId = await AsyncStorage.getItem('userId');
        const storedUsername = await AsyncStorage.getItem('username');

        const currentAuth = (socket.auth || {}) as any;

        if (socket.connected) {
            if (storedUserId && currentAuth.userId === storedUserId) return;
            if (!storedUserId && !guestUsername) return;
            socket.disconnect();
        }

        if (storedToken && storedUserId) {
            socket.auth = { token: storedToken, userId: storedUserId, username: storedUsername };
        } else if (guestUsername) {
            socket.auth = { username: guestUsername };
        } else {
            socket.auth = {};
        }

        socket.connect();
    } catch (e) {
        console.error('Auth initialization error', e);
        socket.connect();
    }
};

// Persist whatever identity the server confirms (guest or registered)
socket.on('auth_success', async ({ userId, token, username }) => {
    console.log('[Socket] Auth Success:', username, userId);
    (socket.auth as any) = { token, userId, username };
    try {
        await AsyncStorage.setItem('authToken', token);
        await AsyncStorage.setItem('userId', userId);
        await AsyncStorage.setItem('username', username);
    } catch (e) {
        console.error('Failed to save auth data', e);
    }
});
