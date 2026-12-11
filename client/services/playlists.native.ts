/**
 * Playlists made on the phone (offline library). Stored next to the
 * downloads; they work without the server. A playlist linked to the profile
 * is sent there (as a private saved list) whenever the server is reachable
 * and the user is signed in: on every change, and when the server comes back.
 */
import { useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import {
    addSong, markSynced, needsSync, profileSongs, newPlaylist, OfflinePlaylist, parsePlaylists, PlaylistSong, removeSong, renamePlaylist, setLinked,
} from '../systems/offline/library';
import { getConnection, subscribeConnection } from './connection';
import { saveList, updateSavedList } from './lists';
import { ServerUnreachableError } from './serverFetch';

export const playlistsSupported = true;

const file = new File(new Directory(Paths.document, 'downloads'), 'playlists.json');

let playlists: OfflinePlaylist[] | null = null;
const listeners = new Set<() => void>();

const read = (): OfflinePlaylist[] => {
    if (playlists) return playlists;
    try {
        playlists = parsePlaylists(file.exists ? file.textSync() : null);
    } catch {
        playlists = [];
    }
    return playlists;
};

const write = (next: OfflinePlaylist[]) => {
    playlists = next;
    try {
        if (!file.exists) file.create({ intermediates: true });
        file.write(JSON.stringify(next));
    } catch {
        // kept in memory for this session
    }
    listeners.forEach(l => l());
};

const change = (id: string, fn: (p: OfflinePlaylist) => OfflinePlaylist) => {
    write(read().map(p => (p.id === id ? fn(p) : p)));
    void syncPlaylists();
};

export const getPlaylists = (): OfflinePlaylist[] => read();

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};

export const usePlaylists = (): OfflinePlaylist[] => useSyncExternalStore(subscribe, read, read);

export const createPlaylist = (name: string): OfflinePlaylist => {
    const p = newPlaylist(`${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name, Date.now());
    write([p, ...read()]);
    return p;
};

/** Deletes the phone's copy; a linked profile copy stays on the profile. */
export const deletePlaylist = (id: string) => write(read().filter(p => p.id !== id));

export const renameOfflinePlaylist = (id: string, name: string) => change(id, p => renamePlaylist(p, name, Date.now()));
export const addToPlaylist = (id: string, song: PlaylistSong) => change(id, p => addSong(p, song, Date.now()));
export const removeFromPlaylist = (id: string, videoId: string) => change(id, p => removeSong(p, videoId, Date.now()));
export const linkPlaylist = (id: string, linked: boolean) => change(id, p => setLinked(p, linked));

/** Signed in with a registered account (guests have no profile lists). */
const signedIn = async (): Promise<boolean> => {
    const [token, isGuest] = await Promise.all([AsyncStorage.getItem('authToken'), AsyncStorage.getItem('isGuest')]);
    return !!token && isGuest !== '1';
};

let syncing: Promise<void> | null = null;

/** Send linked playlists' changes to the profile, if the server is there. */
export const syncPlaylists = (): Promise<void> => {
    if (syncing) return syncing;
    syncing = (async () => {
        if (getConnection().server !== true || !(await signedIn())) return;
        for (const p of read().filter(needsSync)) {
            const syncedAt = Date.now();
            let serverId: string;
            try {
                try {
                    serverId = p.serverId
                        ? (await updateSavedList(p.serverId, { name: p.name, items: profileSongs(p.songs) })).id
                        : (await saveList(p.name, profileSongs(p.songs))).id;
                } catch (e) {
                    // The profile's copy is gone (deleted there, or another account's): make a new one
                    if (!p.serverId || e instanceof ServerUnreachableError) throw e;
                    serverId = (await saveList(p.name, profileSongs(p.songs))).id;
                }
            } catch (e) {
                if (e instanceof ServerUnreachableError) return; // retried when the server is back
                continue;
            }
            write(read().map(q => (q.id === p.id ? markSynced(q, serverId, syncedAt) : q)));
        }
    })().finally(() => { syncing = null; });
    return syncing;
};

// The server came back: catch the profile up
let wasUp = getConnection().server === true;
subscribeConnection(() => {
    const up = getConnection().server === true;
    if (up && !wasUp) void syncPlaylists();
    wasUp = up;
});
