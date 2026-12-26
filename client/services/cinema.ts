import { API_URL } from './api';
import { authHeaders } from './authHeaders';
import type { SubtitleOption } from '../systems/cinema/subtitles';

export type CinemaType = 'movie' | 'series';

export interface CinemaResult {
    id: string; // IMDb id (tt…) or "tmdb:<id>"
    type: CinemaType;
    name: string;
    poster: string | null;
    year: string | null;
    rating: string | null;
    description: string | null;
}

export interface CinemaEpisode {
    id: string; // tt…:season:episode
    season: number;
    episode: number;
    title: string;
    released: string | null;
    thumbnail: string | null;
    overview: string | null;
}

export interface CinemaMeta {
    id: string; // IMDb id
    type: CinemaType;
    name: string;
    poster: string | null;
    background: string | null;
    logo: string | null;
    year: string | number | null;
    runtime: string | null;
    rating: string | null;
    genres: string[];
    description: string | null;
    cast: string[];
    videos: CinemaEpisode[];
}

/** How likely a browser <video> is to play the file. */
export type Compatibility = 'good' | 'partial' | 'poor' | 'unknown';

export interface CinemaStream {
    infoHash: string;
    fileIdx: number | null;
    sources: string[];
    name: string;
    filename: string;
    quality: string | null;
    seeders: number | null;
    size: number | null;
    source: string | null;
    compatibility: Compatibility;
}

/** A stream to play or queue, as sent to the server. */
export interface CinemaPlayRequest {
    title: string;
    type: CinemaType;
    imdbId: string | null;
    season?: number | null;
    episode?: number | null;
    poster?: string | null;
    background?: string | null;
    stream: Pick<CinemaStream, 'infoHash' | 'fileIdx' | 'sources' | 'filename' | 'quality'>;
}

/** A stream on the user's watchlist. */
export type WatchlistItem = CinemaPlayRequest & { id: string };

/** The same film with sound browsers can decode, playable from any second on. */
export interface ConvertedStream {
    path: string;
    duration: number;
    /** Seconds every timestamp is ahead of the film. */
    tsOffset: number;
    mime: string;
}

/** What the server puts on `currentVideo.cinema` while a torrent is on screen. */
export interface CinemaInfo {
    infoHash: string;
    fileIdx: number;
    fileName: string;
    size: number;
    mime: string;
    streamPath: string;
    type: CinemaType;
    imdbId: string | null;
    season: number | null;
    episode: number | null;
    poster: string | null;
    background: string | null;
    quality: string | null;
    /** Set when browsers can't decode the file's own sound. */
    converted?: ConvertedStream | null;
}

export interface TorrentStats {
    peers: number;
    downloadSpeed: number;
    uploadSpeed: number;
    downloaded: number;
}

const getJSON = async <T>(path: string, init?: RequestInit): Promise<T> => {
    const res = await fetch(`${API_URL}${path}`, init);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data as T;
};

export const cinemaApi = {
    status: () => getJSON<{ enabled: boolean; metadata: 'tmdb' | 'cinemeta' }>('/api/cinema/status'),

    search: async (type: CinemaType, q: string) =>
        (await getJSON<{ results: CinemaResult[] }>(`/api/cinema/search?type=${type}&q=${encodeURIComponent(q)}`)).results,

    meta: async (type: CinemaType, id: string) =>
        (await getJSON<{ meta: CinemaMeta }>(`/api/cinema/meta/${type}/${encodeURIComponent(id)}`)).meta,

    streams: async (type: CinemaType, id: string) =>
        (await getJSON<{ streams: CinemaStream[] }>(`/api/cinema/streams/${type}/${encodeURIComponent(id)}`)).streams,

    stats: (infoHash: string) => getJSON<TorrentStats>(`/api/cinema/stats/${infoHash}`),

    /** Subtitles for the file on screen: the torrent's own, then OpenSubtitles. */
    subtitles: async (info: CinemaInfo) => {
        const q = new URLSearchParams({
            infoHash: info.infoHash,
            fileIdx: String(info.fileIdx),
            type: info.type,
            fileName: info.fileName,
        });
        if (info.imdbId) q.set('imdbId', info.imdbId);
        if (info.season) q.set('season', String(info.season));
        if (info.episode) q.set('episode', String(info.episode));
        return (await getJSON<{ subtitles: SubtitleOption[] }>(`/api/cinema/subtitles?${q}`)).subtitles;
    },

    /** A subtitle as WebVTT text. */
    subtitleVtt: async (option: SubtitleOption) => {
        const res = await fetch(`${API_URL}${option.path}`);
        if (!res.ok) throw new Error(`Couldn't load the subtitle (${res.status})`);
        return res.text();
    },
};

const signedIn = async () => ({ 'Content-Type': 'application/json', ...(await authHeaders()) });

/** The signed-in user's own list of streams (registered accounts only). */
export const watchlistApi = {
    list: async () =>
        (await getJSON<{ items: WatchlistItem[] }>('/api/cinema/watchlist', { headers: await signedIn() })).items,

    add: async (req: CinemaPlayRequest) =>
        (await getJSON<{ item: WatchlistItem }>('/api/cinema/watchlist', { method: 'POST', headers: await signedIn(), body: JSON.stringify(req) })).item,

    remove: async (id: string) =>
        getJSON<unknown>(`/api/cinema/watchlist/${encodeURIComponent(id)}`, { method: 'DELETE', headers: await signedIn() }),
};

export const streamUrl = (info: CinemaInfo) => `${API_URL}${info.streamPath}`;

export const formatBytes = (n: number | null | undefined): string => {
    if (!n || n <= 0) return '—';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1000)));
    return `${(n / 1000 ** i).toFixed(i >= 3 ? 1 : 0)} ${units[i]}`;
};
