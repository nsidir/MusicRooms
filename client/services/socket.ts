import io from 'socket.io-client';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Use localhost for iOS, 10.0.2.2 for Android emulator
const DEV_URL = 'http://192.168.1.196:3000';

export const socket = io(DEV_URL, {
    autoConnect: false,
});

export const initializeSocket = async (username?: string) => {
    try {
        const storedToken = await AsyncStorage.getItem('authToken');
        const storedUserId = await AsyncStorage.getItem('userId');
        const storedUsername = await AsyncStorage.getItem('username');

        if (storedToken && storedUserId) {
            socket.auth = { token: storedToken, userId: storedUserId, username: storedUsername };
        } else if (username) {
            socket.auth = { username };
        }

        socket.connect();
    } catch (e) {
        console.error('Auth initialization error', e);
        socket.connect();
    }
};

socket.on('auth_success', async ({ userId, token, username }) => {
    console.log('[Socket] Auth Success:', username, userId);
    try {
        await AsyncStorage.setItem('authToken', token);
        await AsyncStorage.setItem('userId', userId);
        await AsyncStorage.setItem('username', username);
    } catch (e) {
        console.error('Failed to save auth data', e);
    }
});

let timeOffset = 0;

export const syncTimeWithServer = () => {
    const start = Date.now();
    socket.emit('sync_time', {}, (response: { serverTime: number }) => {
        const end = Date.now();
        const rtt = end - start;
        // Estimated server time at the moment of 'end' is response.serverTime + (rtt / 2)
        // Offset = (serverTime + rtt/2) - clientTime(end)
        const estimatedServerTime = response.serverTime + (rtt / 2);
        timeOffset = estimatedServerTime - end;
        console.log(`Time synced. Offset: ${timeOffset}ms, RTT: ${rtt}ms`);
    });
};

export const getServerTime = () => {
    return Date.now() + timeOffset;
};
