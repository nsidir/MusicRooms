import io from 'socket.io-client';
import { Platform } from 'react-native';

// Use localhost for iOS, 10.0.2.2 for Android emulator
// Use localhost for iOS, 10.0.2.2 for Android emulator
const DEV_URL = 'http://192.168.1.196:3000';

export const socket = io(DEV_URL, {
    autoConnect: false,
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
