/**
 * YouTube search straight from the phone (YouTube's own web search API), so
 * songs can be found and saved while the MusicRooms server is down.
 */

import { timeoutSignal } from './timeout';

export interface SearchResult {
    videoId: string;
    title: string;
    channel: string | null;
    /** "3:45", as YouTube shows it. */
    duration: string | null;
}

const SEARCH_ENDPOINT = 'https://www.youtube.com/youtubei/v1/search?prettyPrint=false';
const VIDEOS_ONLY = 'EgIQAQ%3D%3D';
const VIDEO_ID = /^[\w-]{11}$/;

export const searchRequest = (query: string) => ({
    method: 'POST' as const,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
        query,
        params: VIDEOS_ONLY,
        context: { client: { clientName: 'WEB', clientVersion: '2.20260708.00.00', hl: 'en' } },
    }),
});

const text = (t: any): string | null => t?.simpleText ?? (Array.isArray(t?.runs) ? t.runs.map((r: any) => r.text).join('') : null);

/** Video results of a search response, in order, without duplicates or live streams. */
export const parseSearchResults = (response: unknown): SearchResult[] => {
    const results: SearchResult[] = [];
    const seen = new Set<string>();
    const walk = (node: any) => {
        if (!node || typeof node !== 'object') return;
        const v = node.videoRenderer;
        if (v && VIDEO_ID.test(v.videoId) && !seen.has(v.videoId)) {
            const duration = text(v.lengthText);
            const title = text(v.title);
            // No length: a live stream or premiere, which can't be saved
            if (duration && title) {
                seen.add(v.videoId);
                results.push({ videoId: v.videoId, title, channel: text(v.ownerText), duration });
            }
        }
        for (const value of Object.values(node)) walk(value);
    };
    walk(response);
    return results;
};

/** The video id in a YouTube link (or a bare id), or null. */
export const youtubeIdFrom = (input: string): string | null => {
    const s = input.trim();
    if (VIDEO_ID.test(s)) return s;
    const m = s.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/|music\.youtube\.com\/watch\?(?:.*&)?v=)([\w-]{11})/);
    return m ? m[1] : null;
};

export const searchYouTube = async (query: string): Promise<SearchResult[]> => {
    const res = await fetch(SEARCH_ENDPOINT, { ...searchRequest(query), signal: timeoutSignal(10_000) });
    if (!res.ok) throw new Error(`Search failed (HTTP ${res.status})`);
    return parseSearchResults(await res.json());
};

/** A video's title (YouTube's oEmbed), or null when it can't be had. */
export const videoTitle = async (videoId: string): Promise<string | null> => {
    try {
        const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`,
            { signal: timeoutSignal(8000) });
        if (!res.ok) return null;
        const data = await res.json();
        return typeof data?.title === 'string' ? data.title : null;
    } catch {
        return null;
    }
};
