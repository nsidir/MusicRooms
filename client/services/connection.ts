/**
 * Whether the app can reach the internet and the MusicRooms server, for the
 * offline screens: the device's network state (expo-network) and the room
 * socket's connection. `server` is null until the first connection attempt
 * settles, so nothing flashes "offline" on startup.
 */
import { useSyncExternalStore } from 'react';
import * as Network from 'expo-network';
import { socket } from './socket';

export interface ConnectionState {
    internet: boolean;
    server: boolean | null;
    /** The device's network state has been read at least once. */
    networkChecked: boolean;
}

let state: ConnectionState = { internet: true, server: socket.connected ? true : null, networkChecked: false };
const listeners = new Set<() => void>();
const set = (next: Partial<ConnectionState>) => {
    if (Object.entries(next).every(([k, v]) => state[k as keyof ConnectionState] === v)) return;
    state = { ...state, ...next };
    listeners.forEach(l => l());
};

const fromNetwork = (n: Network.NetworkState) => set({ internet: n.isConnected !== false && n.isInternetReachable !== false, networkChecked: true });

// Not while the web build renders pages ahead of time (no window there)
if (typeof window !== 'undefined') {
    Network.getNetworkStateAsync().then(fromNetwork).catch(() => set({ networkChecked: true }));
    Network.addNetworkStateListener(fromNetwork);
}

socket.on('connect', () => set({ server: true }));
socket.on('connect_error', () => set({ server: false }));
socket.on('disconnect', (reason) => {
    // Our own disconnect (logout, identity switch) isn't the server going away
    if (reason !== 'io client disconnect') set({ server: false });
});

export const getConnection = (): ConnectionState => state;

export const subscribeConnection = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};

export const useConnection = (): ConnectionState => useSyncExternalStore(subscribeConnection, getConnection, getConnection);

/** Offline as far as the app is concerned: no internet, or the server isn't answering. */
export const isOffline = (c: ConnectionState): boolean => !c.internet || c.server === false;

/** Try the server again now (the socket otherwise retries on its own backoff). */
export const retryConnection = () => {
    if (!socket.connected) socket.connect();
};
