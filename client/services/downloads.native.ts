/**
 * Songs saved on the phone for offline listening: the track's audio (m4a,
 * straight from YouTube, or the server's GET /api/audio/:videoId when that
 * fails) and its cover, in the app's documents folder, with a small JSON
 * index. Plays without the server or a connection once saved.
 */
import { useSyncExternalStore } from 'react';
import { Directory, File, Paths } from 'expo-file-system';
import { audioUrl } from '../systems/audio/buffers';
import { resolveStream } from '../systems/stream/resolve';
import { STREAM_USER_AGENT } from '../systems/stream/youtube';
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

/** YouTube serves big files faster in ranges than in one request. */
const CHUNK_BYTES = 10 * 1024 * 1024;

const fromYouTube = async (videoId: string): Promise<Uint8Array> => {
    const stream = await resolveStream(videoId, true);
    if (stream.contentType !== 'progressive') throw new Error('No single-file stream');
    const parts: Uint8Array[] = [];
    for (let start = 0; ; start += CHUNK_BYTES) {
        const res = await fetch(`${stream.uri}&range=${start}-${start + CHUNK_BYTES - 1}`, { headers: { 'User-Agent': STREAM_USER_AGENT } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const part = new Uint8Array(await res.arrayBuffer());
        parts.push(part);
        if (part.byteLength < CHUNK_BYTES) break;
    }
    const bytes = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
    let offset = 0;
    for (const p of parts) {
        bytes.set(p, offset);
        offset += p.byteLength;
    }
    if (bytes.byteLength === 0) throw new Error('Empty stream');
    return bytes;
};

const fromServer = async (videoId: string): Promise<Uint8Array> => {
    let res: Response;
    try {
        res = await fetch(audioUrl(videoId));
    } catch {
        throw new Error('Couldn\u2019t download this song. Check your connection and try again.');
    }
    if (!res.ok) throw new Error('Couldn\u2019t download this song right now. Try again later.');
    return new Uint8Array(await res.arrayBuffer());
};

/** The song's audio: from YouTube directly, else from the server. */
const fetchAudio = async (videoId: string): Promise<Uint8Array> => {
    try {
        return await fromYouTube(videoId);
    } catch {
        return fromServer(videoId);
    }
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
        const bytes = await fetchAudio(videoId);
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
