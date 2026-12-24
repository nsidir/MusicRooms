// YouTube Music search via ytmusic-api (unofficial InnerTube client).
// Unauthenticated, no YouTube API key involved — same approach the old
// Python ytmusicapi sidecar used, now in-process.
const YTMusicModule = require('ytmusic-api');
const YTMusic = YTMusicModule.default || YTMusicModule;

const SONG_LIMIT = 8;
const VIDEO_LIMIT = 4;
const MAX_RESULTS = 12;
const SEARCH_TIMEOUT_MS = 8000;

// initialize() fetches YouTube Music's client config once; the instance is
// then reusable across requests. Reset on failure so the next call retries.
let clientPromise = null;
const getClient = () => {
    if (!clientPromise) {
        const yt = new YTMusic();
        clientPromise = yt.initialize().then(() => yt).catch((e) => {
            clientPromise = null;
            throw e;
        });
    }
    return clientPromise;
};

const formatDuration = (seconds) => {
    if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return null;
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = String(Math.floor(seconds % 60)).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};

const normalize = (item) => {
    if (!item?.videoId) return null;
    const thumbs = item.thumbnails || [];
    return {
        videoId: item.videoId,
        title: item.name || item.videoId,
        artists: item.artist?.name || '',
        duration: formatDuration(item.duration),
        thumbnail: thumbs.length ? thumbs[thumbs.length - 1].url : null,
        resultType: item.type ? item.type.toLowerCase() : null,
    };
};

const withTimeout = (promise, ms) => Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('search timeout')), ms)),
]);

const searchTracks = async (query) => {
    const yt = await getClient();
    const [songs, videos] = await withTimeout(
        Promise.all([yt.searchSongs(query), yt.searchVideos(query)]),
        SEARCH_TIMEOUT_MS
    );

    const results = [];
    const seen = new Set();
    for (const item of [...songs.slice(0, SONG_LIMIT), ...videos.slice(0, VIDEO_LIMIT)]) {
        const normalized = normalize(item);
        if (normalized && !seen.has(normalized.videoId)) {
            seen.add(normalized.videoId);
            results.push(normalized);
        }
    }
    return results.slice(0, MAX_RESULTS);
};

/** YouTube Music's songs for a query, as it returns them: { videoId, name, artist, duration (s) }. */
const searchSongs = async (query) => {
    const yt = await getClient();
    return withTimeout(yt.searchSongs(query), SEARCH_TIMEOUT_MS);
};

module.exports = { searchTracks, searchSongs };
