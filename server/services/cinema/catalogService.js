// Cinema mode catalog: find movies / series and their torrent streams.
//
// - Metadata: Cinemeta (Stremio's own catalog addon, no key needed). When
//   TMDB_API_KEY is set, search and the "popular" shelf come from TMDB instead
//   (better relevance and artwork); TMDB ids are mapped to IMDb ids, which is
//   what stream addons key on.
// - Streams: a Stremio stream addon, torrentio by default
//   (CINEMA_STREAM_ADDON can point at a configured torrentio URL, e.g. one
//   with providers / quality filters baked into its path).
// Responses are cached in Redis.

const redis = require('../../redisClient');
const stremio = require('./stremio');
const { isVideo, mimeOf } = require('./torrentEngine');

const META_ADDON = process.env.CINEMA_META_ADDON || 'https://v3-cinemeta.strem.io';
const STREAM_ADDON = process.env.CINEMA_STREAM_ADDON || 'https://torrentio.strem.fun';
const TMDB_KEY = process.env.TMDB_API_KEY || '';
const TMDB_IMG = 'https://image.tmdb.org/t/p';

const TYPES = new Set(['movie', 'series']);
const IMDB_ID = /^tt\d{5,10}$/;
const TMDB_ID = /^tmdb:\d{1,10}$/;

const isEnabled = () => process.env.CINEMA_ENABLED === 'true';
const metadataSource = () => (TMDB_KEY ? 'tmdb' : 'cinemeta');

const cached = async (key, ttlSeconds, load) => {
    const hit = await redis.get(key).catch(() => null);
    if (hit) return JSON.parse(hit);
    const value = await load();
    redis.set(key, JSON.stringify(value), 'EX', ttlSeconds).catch(() => {});
    return value;
};

// ---------------------------------------------------------------------------
// TMDB
// ---------------------------------------------------------------------------

const tmdb = async (pathname, params = {}) => {
    const url = new URL(`https://api.themoviedb.org/3${pathname}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    const headers = { Accept: 'application/json' };
    // v4 read access tokens are JWTs; v3 keys go in the query string
    if (TMDB_KEY.startsWith('eyJ')) headers.Authorization = `Bearer ${TMDB_KEY}`;
    else url.searchParams.set('api_key', TMDB_KEY);

    const res = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`TMDB HTTP ${res.status}`);
    return res.json();
};

const tmdbKind = (type) => (type === 'series' ? 'tv' : 'movie');

const fromTmdb = (type) => (r) => ({
    id: `tmdb:${r.id}`,
    type,
    name: r.title || r.name || 'Untitled',
    poster: r.poster_path ? `${TMDB_IMG}/w342${r.poster_path}` : null,
    year: (r.release_date || r.first_air_date || '').slice(0, 4) || null,
    rating: r.vote_average ? r.vote_average.toFixed(1) : null,
    description: r.overview || null,
});

const tmdbToImdb = (type, tmdbId) =>
    cached(`cinema:tmdb2imdb:${type}:${tmdbId}`, 7 * 24 * 3600, async () => {
        const ids = await tmdb(`/${tmdbKind(type)}/${tmdbId}/external_ids`);
        return ids.imdb_id || null;
    });

// ---------------------------------------------------------------------------
// Cinemeta
// ---------------------------------------------------------------------------

const fromCinemeta = (type) => (m) => ({
    id: m.id,
    type,
    name: m.name || 'Untitled',
    poster: m.poster || null,
    year: m.releaseInfo ? String(m.releaseInfo).slice(0, 4) : (m.year ? String(m.year) : null),
    rating: m.imdbRating || null,
    description: m.description || null,
});

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

const checkType = (type) => {
    if (!TYPES.has(type)) {
        const err = new Error('type must be "movie" or "series"');
        err.status = 400;
        throw err;
    }
};

/** Search by title; an empty query returns what's popular. */
const search = async (type, query) => {
    checkType(type);
    const q = String(query || '').trim().slice(0, 100);
    const source = metadataSource();

    return cached(`cinema:search:${source}:${type}:${q.toLowerCase()}`, q ? 3600 : 6 * 3600, async () => {
        if (source === 'tmdb') {
            const data = q
                ? await tmdb(`/search/${tmdbKind(type)}`, { query: q, include_adult: 'false' })
                : await tmdb(`/trending/${tmdbKind(type)}/week`);
            return (data.results || []).slice(0, 40).map(fromTmdb(type));
        }
        const data = q
            ? await stremio.searchCatalog(META_ADDON, type, 'top', q)
            : await stremio.fetchCatalog(META_ADDON, type, 'top');
        return (data.metas || []).slice(0, 40).map(fromCinemeta(type));
    });
};

/**
 * Details for one title. `id` is an IMDb id or "tmdb:<id>"; the result always
 * carries the IMDb id stream addons need, and the episode list for series.
 */
const meta = async (type, id) => {
    checkType(type);
    if (!IMDB_ID.test(id) && !TMDB_ID.test(id)) {
        const err = new Error('Invalid id');
        err.status = 400;
        throw err;
    }

    const imdbId = TMDB_ID.test(id) ? await tmdbToImdb(type, id.slice('tmdb:'.length)) : id;
    if (!imdbId) {
        const err = new Error('No IMDb id for this title, so no streams can be found');
        err.status = 404;
        throw err;
    }

    return cached(`cinema:meta:${type}:${imdbId}`, 6 * 3600, async () => {
        const { meta: m } = await stremio.fetchMeta(META_ADDON, type, imdbId);
        if (!m) throw Object.assign(new Error('Title not found'), { status: 404 });
        const videos = type === 'series'
            ? (m.videos || [])
                .filter(v => Number.isInteger(v.season) && Number.isInteger(v.episode ?? v.number))
                .map(v => ({
                    id: v.id || `${imdbId}:${v.season}:${v.episode ?? v.number}`,
                    season: v.season,
                    episode: v.episode ?? v.number,
                    title: v.name || v.title || `Episode ${v.episode ?? v.number}`,
                    released: v.released || v.firstAired || null,
                    thumbnail: v.thumbnail || null,
                    overview: v.overview || v.description || null,
                }))
                .sort((a, b) => a.season - b.season || a.episode - b.episode)
            : [];
        return {
            id: imdbId,
            type,
            name: m.name || 'Untitled',
            poster: m.poster || null,
            background: m.background || null,
            logo: m.logo || null,
            year: m.releaseInfo || m.year || null,
            runtime: m.runtime || null,
            rating: m.imdbRating || null,
            genres: m.genres || [],
            description: m.description || null,
            cast: (m.cast || []).slice(0, 8),
            videos,
        };
    });
};

// Public trackers for streams that list none (peers are found via DHT too)
const DEFAULT_TRACKERS = [
    'udp://tracker.opentrackr.org:1337/announce',
    'udp://open.stealth.si:80/announce',
    'udp://tracker.torrent.eu.org:451/announce',
    'udp://exodus.desync.com:6969/announce',
    'udp://open.demonii.com:1337/announce',
    'wss://tracker.openwebtorrent.com',
].map(t => `tracker:${t}`);

const SIZE_UNITS = { B: 1, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12 };

/**
 * Normalises one torrentio-style stream. Its `title` looks like
 *   "Movie.2023.1080p.WEB.x264\n👤 152 💾 2.1 GB ⚙️ YTS"
 * and `name` like "Torrentio\n1080p".
 */
const normalizeStream = (s) => {
    if (!s || typeof s.infoHash !== 'string' || !/^[0-9a-f]{40}$/i.test(s.infoHash)) return null;

    const lines = String(s.title || s.description || '').split('\n').map(l => l.trim()).filter(Boolean);
    const statsLine = lines.find(l => /👤|💾|⚙️/.test(l)) || '';
    // Other lines: the torrent name, the file inside a pack, a language-flag row
    const textLines = lines.filter(l => l !== statsLine && !/\p{Regional_Indicator}/u.test(l));
    const torrentName = textLines[0] || 'Unknown';
    const filename = s.behaviorHints?.filename
        || textLines.find(l => isVideo(l))
        || torrentName;
    const seeders = Number(/👤\s*(\d+)/.exec(statsLine)?.[1] ?? NaN);
    const sizeMatch = /💾\s*([\d.]+)\s*(B|KB|MB|GB|TB)/i.exec(statsLine);
    const size = s.behaviorHints?.videoSize
        ?? (sizeMatch ? Math.round(Number(sizeMatch[1]) * SIZE_UNITS[sizeMatch[2].toUpperCase()]) : null);
    const source = /⚙️\s*(.+)$/.exec(statsLine)?.[1]?.trim() || null;
    const trackers = (s.sources || []).filter(x => typeof x === 'string' && x.startsWith('tracker:')).slice(0, 30);
    const quality = String(s.name || '').split('\n').slice(1).join(' ').trim() || null;

    // Browsers reliably play MP4 / WebM with H.264; MKV works in Chromium and
    // Firefox for common codecs (not Safari / iOS); HEVC (x265) mostly doesn't
    const ext = isVideo(filename) ? mimeOf(filename) : null;
    const hevc = /\b(x\.?265|hevc|h[ .]?265)\b/i.test(`${torrentName} ${filename}`);
    const compatibility = hevc ? 'poor'
        : ext === 'video/mp4' || ext === 'video/webm' ? 'good'
        : ext === 'video/x-matroska' ? 'partial'
        : 'unknown';

    return {
        infoHash: s.infoHash.toLowerCase(),
        fileIdx: Number.isInteger(s.fileIdx) ? s.fileIdx : null,
        sources: trackers.length ? trackers : DEFAULT_TRACKERS,
        name: torrentName,
        filename,
        quality,
        seeders: Number.isFinite(seeders) ? seeders : null,
        size,
        source,
        compatibility,
    };
};

/** Torrent streams for a movie (tt…) or an episode (tt…:season:episode). */
const streams = async (type, id) => {
    checkType(type);
    const valid = type === 'movie' ? IMDB_ID.test(id) : /^tt\d{5,10}:\d{1,4}:\d{1,4}$/.test(id);
    if (!valid) {
        const err = new Error('Invalid id');
        err.status = 400;
        throw err;
    }
    return cached(`cinema:streams:${type}:${id}`, 15 * 60, async () => {
        const data = await stremio.fetchStreams(STREAM_ADDON, type, id);
        return (data.streams || []).map(normalizeStream).filter(Boolean).slice(0, 60);
    });
};

module.exports = {
    isEnabled,
    metadataSource,
    search,
    meta,
    streams,
    normalizeStream,
};
