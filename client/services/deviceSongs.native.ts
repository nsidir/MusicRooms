/**
 * Music files already on the phone (Android's media store), found by a scan
 * the user starts from the library. The results are remembered between
 * launches; the songs play from their own files and can go in playlists.
 * iOS doesn't let apps read the phone's music files, so it has none.
 */
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library/legacy';
import { DownloadedTrack, LOCAL_PREFIX, parseLibrary, titleFromFileName } from '../systems/offline/library';

export const deviceSongsSupported = Platform.OS === 'android';

export interface DeviceSongsState {
    songs: DownloadedTrack[];
    scanning: boolean;
    /** The user turned down access to their music. */
    denied: boolean;
    /** A scan has run on this phone (so an empty list means "none found"). */
    scanned: boolean;
}

/** Shorter files are ringtones, notification sounds and voice notes (s). */
const MIN_DURATION_S = 30;
const PAGE = 500;

const file = new File(new Directory(Paths.document, 'downloads'), 'device-songs.json');

let state: DeviceSongsState | null = null;
const listeners = new Set<() => void>();

const read = (): DeviceSongsState => {
    if (state) return state;
    let songs: DownloadedTrack[] = [];
    let scanned = false;
    try {
        if (file.exists) {
            songs = parseLibrary(file.textSync());
            scanned = true;
        }
    } catch {
        // scan again
    }
    state = { songs, scanning: false, denied: false, scanned };
    return state;
};

const update = (next: Partial<DeviceSongsState>) => {
    state = { ...read(), ...next };
    listeners.forEach(l => l());
};

/** Find every music file on the phone (asks for access the first time). */
export const scanDeviceSongs = async (): Promise<void> => {
    if (!deviceSongsSupported || read().scanning) return;
    update({ scanning: true });
    try {
        const permission = await MediaLibrary.requestPermissionsAsync(false, ['audio']);
        if (!permission.granted) {
            update({ denied: true });
            return;
        }
        const songs: DownloadedTrack[] = [];
        let after: string | undefined;
        for (;;) {
            const page = await MediaLibrary.getAssetsAsync({
                mediaType: MediaLibrary.MediaType.audio,
                first: PAGE,
                after,
                sortBy: [[MediaLibrary.SortBy.modificationTime, false]],
            });
            for (const a of page.assets) {
                if (a.duration < MIN_DURATION_S) continue;
                songs.push({
                    videoId: `${LOCAL_PREFIX}${a.id}`, title: titleFromFileName(a.filename), audio: a.uri,
                    thumbnail: null, size: 0, savedAt: a.modificationTime || a.creationTime,
                });
            }
            if (!page.hasNextPage) break;
            after = page.endCursor;
        }
        try {
            if (!file.exists) file.create({ intermediates: true });
            file.write(JSON.stringify(songs));
        } catch {
            // kept for this session
        }
        update({ songs, denied: false, scanned: true });
    } catch {
        // the media store is unavailable: keep what was found before
    } finally {
        update({ scanning: false });
    }
};

export const getDeviceSongs = (): DownloadedTrack[] => read().songs;

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};

export const useDeviceSongs = (): DeviceSongsState => useSyncExternalStore(subscribe, read, read);
