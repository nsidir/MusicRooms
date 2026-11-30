import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import io from 'socket.io-client';

// Server URL resolution, in priority order:
// 1. EXPO_PUBLIC_SERVER_URL — explicit override, baked in at build time
//    (required for Cloudflare Pages and native builds: the backend lives
//    on another origin, e.g. https://musicrooms-server.onrender.com)
// 2. Web production without it: same origin — nginx proxies /api and
//    /socket.io to Node (the docker compose setup)
// 3. Web dev: the Expo dev server's host, port 3000
// 4. Native dev: your machine's LAN IP below
// const NATIVE_DEV_SERVER_IP = '172.31.224.211';
const NATIVE_DEV_SERVER_IP = '192.168.1.196';
const DEV_SERVER_PORT = 3000;

const resolveServerUrl = (): string => {
    const explicit = process.env.EXPO_PUBLIC_SERVER_URL;
    if (explicit) return explicit;

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
        return __DEV__
            ? `http://${window.location.hostname}:${DEV_SERVER_PORT}`
            : window.location.origin;
    }
    return `http://${NATIVE_DEV_SERVER_IP}:${DEV_SERVER_PORT}`;
};

export const SERVER_URL = resolveServerUrl();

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
socket.on('auth_success', async ({ userId, token, username, isGuest }) => {
    console.log('[Socket] Auth Success:', username, userId);
    (socket.auth as any) = { token, userId, username };
    try {
        await AsyncStorage.setItem('authToken', token);
        await AsyncStorage.setItem('userId', userId);
        await AsyncStorage.setItem('username', username);
        await AsyncStorage.setItem('isGuest', isGuest ? '1' : '0');
    } catch (e) {
        console.error('Failed to save auth data', e);
    }
});
