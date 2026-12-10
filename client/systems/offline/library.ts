/**
 * Songs saved on the device for offline listening (pure list logic; the files
 * themselves live in services/downloads).
 */
export interface DownloadedTrack {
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
