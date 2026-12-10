/**
 * Songs saved on the phone for offline listening: the server's audio for the
 * track (GET /api/audio/:videoId, m4a) and its cover, in the app's documents
 * folder, with a small JSON index. Works without the server once saved.
 */
import { useSyncExternalStore } from 'react';
import { Directory, File, Paths } from 'expo-file-system';
import { audioUrl } from '../systems/audio/buffers';
import { DownloadedTrack, parseLibrary, withoutTrack, withTrack } from '../systems/offline/library';

export const downloadsSupported = true;

export interface DownloadsState {
    tracks: DownloadedTrack[];
    /** videoIds being saved right now. */
    saving: string[];
}

const dir = new Directory(Paths.document, 'downloads');
const indexFile = new File(dir, 'library.json');

let state: DownloadsState | null = null;
const listeners = new Set<() => void>();

const read = (): DownloadsState => {
    if (state) return state;
    try {
        if (!dir.exists) dir.create({ intermediates: true });
        // Entries whose audio file went missing are dropped
        const tracks = parseLibrary(indexFile.exists ? indexFile.textSync() : null)
            .filter(t => new File(t.audio).exists);
        state = { tracks, saving: [] };
    } catch {
        state = { tracks: [], saving: [] };
    }
    return state;
};

const update = (next: Partial<DownloadsState>) => {
    state = { ...read(), ...next };
    listeners.forEach(l => l());
};

const saveIndex = (tracks: DownloadedTrack[]) => {
    if (!indexFile.exists) indexFile.create({ intermediates: true });
    indexFile.write(JSON.stringify(tracks));
};

const writeBytes = (file: File, bytes: Uint8Array) => {
    file.create({ intermediates: true, overwrite: true });
    file.write(bytes);
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
};

export const useDownloads = (): DownloadsState => useSyncExternalStore(subscribe, read, read);

export const getDownloads = (): DownloadedTrack[] => read().tracks;

/** Save a song for offline listening. Rejects with a readable message when the server can't provide it. */
export const downloadTrack = async (videoId: string, title: string): Promise<void> => {
    if (read().saving.includes(videoId)) return;
    update({ saving: [...read().saving, videoId] });
    try {
        let res: Response;
        try {
            res = await fetch(audioUrl(videoId));
        } catch {
            throw new Error('Could not reach the server');
        }
        if (!res.ok) {
            throw new Error(res.status === 503 ? 'The server can\'t provide audio right now' : `Download failed (HTTP ${res.status})`);
        }
        const bytes = new Uint8Array(await res.arrayBuffer());
        const audio = new File(dir, `${videoId}.m4a`);
        writeBytes(audio, bytes);

        // The cover is a nice-to-have: offline, the list shows a placeholder without it
        let thumbnail: string | null = null;
        try {
            const img = await fetch(`https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/mqdefault.jpg`);
            if (img.ok) {
                const cover = new File(dir, `${videoId}.jpg`);
                writeBytes(cover, new Uint8Array(await img.arrayBuffer()));
                thumbnail = cover.uri;
            }
        } catch {
            // no cover
        }

        const tracks = withTrack(read().tracks, {
            videoId, title, audio: audio.uri, thumbnail, size: bytes.byteLength, savedAt: Date.now(),
        });
        saveIndex(tracks);
        update({ tracks });
    } finally {
        update({ saving: read().saving.filter(id => id !== videoId) });
    }
};

/** Remove a saved song and its files. */
export const deleteDownload = (videoId: string) => {
    const track = read().tracks.find(t => t.videoId === videoId);
    for (const uri of [track?.audio, track?.thumbnail]) {
        try {
            if (uri) {
                const f = new File(uri);
                if (f.exists) f.delete();
            }
        } catch {
            // already gone
        }
    }
    const tracks = withoutTrack(read().tracks, videoId);
    saveIndex(tracks);
    update({ tracks });
};
