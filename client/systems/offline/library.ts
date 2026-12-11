/**
 * Songs saved on the device for offline listening (pure list logic; the files
 * themselves live in services/downloads).
 */
export interface DownloadedTrack {
    /** The YouTube video id, or LOCAL_PREFIX + an id for an audio file from the phone. */
    videoId: string;
    title: string;
    /** file:// URI of the saved audio (m4a). */
    audio: string;
    /** file:// URI of the saved cover image, if it could be fetched. */
    thumbnail: string | null;
    /** Bytes on disk (audio). */
    size: number;
    savedAt: number;
}

/** Ids of songs imported from the phone's own audio files (not on YouTube). */
export const LOCAL_PREFIX = 'local-';

export const isLocalSong = (id: string): boolean => id.startsWith(LOCAL_PREFIX);

/** A file name as a song title: no extension, underscores as spaces. */
export const titleFromFileName = (name: string): string =>
    name.replace(/\.[a-z0-9]{1,5}$/i, '').replace(/_/g, ' ').trim() || 'Untitled';

/** The songs a profile list can hold: YouTube ones (the phone's own files stay on the phone). */
export const profileSongs = (songs: PlaylistSong[]): PlaylistSong[] => songs.filter(s => !isLocalSong(s.videoId));

/** `list` with `track` first (replacing an earlier copy of the same song). */
export const withTrack = (list: DownloadedTrack[], track: DownloadedTrack): DownloadedTrack[] =>
    [track, ...list.filter(t => t.videoId !== track.videoId)];

export const withoutTrack = (list: DownloadedTrack[], videoId: string): DownloadedTrack[] =>
    list.filter(t => t.videoId !== videoId);

/** The library as stored; anything unreadable counts as empty, malformed entries are dropped. */
export const parseLibrary = (raw: string | null): DownloadedTrack[] => {
    try {
        const data = JSON.parse(raw || '[]');
        if (!Array.isArray(data)) return [];
        return data.filter((t): t is DownloadedTrack =>
            !!t && typeof t.videoId === 'string' && typeof t.title === 'string' && typeof t.audio === 'string');
    } catch {
        return [];
    }
};

/** The track after `index`, wrapping round to the first; -1 for an empty list. */
export const nextIndex = (length: number, index: number): number => (length === 0 ? -1 : (index + 1) % length);

/** "4.2 MB" */
export const formatSize = (bytes: number): string => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

/** The index of the track before `index`, wrapping round to the last; -1 for an empty list. */
export const prevIndex = (length: number, index: number): number =>
    (length === 0 ? -1 : (index - 1 + length) % length);

// --- Playlists made on the phone ---

/** The server's limit for a saved list. */
export const PLAYLIST_MAX_SONGS = 200;

export interface PlaylistSong {
    videoId: string;
    title: string;
}

export interface OfflinePlaylist {
    id: string;
    name: string;
    songs: PlaylistSong[];
    /** Kept in step with a saved list on the user's profile. */
    linked: boolean;
    /** That saved list's id, once created. */
    serverId: string | null;
    /** Changed since it was last sent to the profile. */
    dirty: boolean;
    updatedAt: number;
}

export const newPlaylist = (id: string, name: string, now: number): OfflinePlaylist =>
    ({ id, name: name.trim() || 'New playlist', songs: [], linked: false, serverId: null, dirty: true, updatedAt: now });

const edited = (p: OfflinePlaylist, changes: Partial<OfflinePlaylist>, now: number): OfflinePlaylist =>
    ({ ...p, ...changes, dirty: true, updatedAt: now });

export const renamePlaylist = (p: OfflinePlaylist, name: string, now: number): OfflinePlaylist =>
    (name.trim() ? edited(p, { name: name.trim() }, now) : p);

/** Adds the song at the end (no duplicates, at most PLAYLIST_MAX_SONGS). */
export const addSong = (p: OfflinePlaylist, song: PlaylistSong, now: number): OfflinePlaylist =>
    (p.songs.some(s => s.videoId === song.videoId) || p.songs.length >= PLAYLIST_MAX_SONGS
        ? p
        : edited(p, { songs: [...p.songs, { videoId: song.videoId, title: song.title }] }, now));

export const removeSong = (p: OfflinePlaylist, videoId: string, now: number): OfflinePlaylist =>
    edited(p, { songs: p.songs.filter(s => s.videoId !== videoId) }, now);

/** Link to (or unlink from) the profile; unlinking leaves the profile's copy alone. */
export const setLinked = (p: OfflinePlaylist, linked: boolean): OfflinePlaylist => ({ ...p, linked, dirty: linked || p.dirty });

/** Linked playlists the profile hasn't seen the latest of. */
export const needsSync = (p: OfflinePlaylist): boolean => p.linked && (p.dirty || !p.serverId);

/** After a successful sync of the playlist as it was at `syncedAt`. */
export const markSynced = (p: OfflinePlaylist, serverId: string, syncedAt: number): OfflinePlaylist =>
    ({ ...p, serverId, dirty: p.updatedAt > syncedAt });

/** Stored playlists; anything unreadable counts as empty, malformed entries are dropped. */
export const parsePlaylists = (raw: string | null): OfflinePlaylist[] => {
    try {
        const data = JSON.parse(raw || '[]');
        if (!Array.isArray(data)) return [];
        return data
            .filter(p => !!p && typeof p.id === 'string' && typeof p.name === 'string' && Array.isArray(p.songs))
            .map(p => ({
                id: p.id,
                name: p.name,
                songs: p.songs.filter((s: any) => s && typeof s.videoId === 'string' && typeof s.title === 'string'),
                linked: !!p.linked,
                serverId: typeof p.serverId === 'string' ? p.serverId : null,
                dirty: p.dirty !== false,
                updatedAt: Number(p.updatedAt) || 0,
            }));
    } catch {
        return [];
    }
};
