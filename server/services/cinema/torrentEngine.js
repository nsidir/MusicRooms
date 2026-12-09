// Torrent → HTTP streaming engine for Cinema mode.
//
// One lazily-created WebTorrent client serves every room. Torrents download
// only the pieces players ask for (sequential, with readahead), and each file
// is served over the main Express app at
//   GET /api/cinema/stream/<infohash>/<fileIdx>/<name>
// with HTTP Range support, so every member's <video> element streams from the
// server. Idle torrents are dropped (and their data deleted) after a while,
// and at most CINEMA_MAX_TORRENTS stay active.

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');

const errMsg = (err) => (err instanceof Error ? err.message : String(err));

// Pieces fetched first for each read: just what the player is waiting on.
// Read-ahead beyond that comes from WebTorrent's own sequential stream
// selection; marking megabytes "critical" at once only makes the bytes the
// player needs now compete with the rest.
const URGENT_PIECES = 2;
// Prefetched when a film is picked, while the room's loading banner is up:
// containers keep their headers at the start and (MKV cues / some MP4 moov
// atoms) their index at the end, and players read both before the first frame.
const PREFETCH_HEAD_BYTES = 8 << 20;
const PREFETCH_TAIL_BYTES = 4 << 20;
const METADATA_TIMEOUT_MS = 60_000;
const IDLE_MS = (Number(process.env.CINEMA_IDLE_MINUTES) || 30) * 60_000;
const MAX_TORRENTS = Math.max(1, Number(process.env.CINEMA_MAX_TORRENTS) || 3);
const CACHE_DIR = process.env.CINEMA_CACHE_DIR || path.join(os.tmpdir(), 'musicrooms-cinema');

const VIDEO_MIME = {
    '.avi': 'video/x-msvideo',
    '.m4v': 'video/mp4',
    '.mkv': 'video/x-matroska',
    '.mov': 'video/quicktime',
    '.mp4': 'video/mp4',
    '.mpeg': 'video/mpeg',
    '.mpg': 'video/mpeg',
    '.ts': 'video/mp2t',
    '.webm': 'video/webm',
};

const SUBTITLE_EXTS = new Set(['.srt', '.vtt']);
const MAX_SUBTITLE_BYTES = 4 << 20;

const extOf = (name) => path.posix.extname(String(name)).toLowerCase();
const isVideo = (name) => Object.hasOwn(VIDEO_MIME, extOf(name));
const isSubtitle = (name) => SUBTITLE_EXTS.has(extOf(name));
const mimeOf = (name) => VIDEO_MIME[extOf(name)] ?? 'application/octet-stream';

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested)
// ---------------------------------------------------------------------------

/**
 * Parses a single `bytes=` range. null = serve the whole file (no header,
 * malformed, or multi-range — players only ever send one range).
 */
const parseRange = (header, size) => {
    if (!header) return null;
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(header).trim());
    if (!m) return null;
    const [, s = '', e = ''] = m;
    if (s === '' && e === '') return null;

    if (s === '') {
        const suffix = Number(e);
        if (suffix === 0 || size === 0) return 'unsatisfiable';
        return { start: Math.max(0, size - suffix), end: size - 1 };
    }
    const start = Number(s);
    if (start >= size) return 'unsatisfiable';
    if (e !== '' && Number(e) < start) return 'unsatisfiable';
    return { start, end: e === '' ? size - 1 : Math.min(Number(e), size - 1) };
};

const base32ToHex = (s) => {
    const alphabet = 'abcdefghijklmnopqrstuvwxyz234567';
    let bits = 0;
    let value = 0;
    const bytes = [];
    for (const ch of s.toLowerCase()) {
        value = ((value << 5) | alphabet.indexOf(ch)) & 0x1fff;
        bits += 5;
        if (bits >= 8) {
            bytes.push((value >>> (bits - 8)) & 0xff);
            bits -= 8;
        }
    }
    return Buffer.from(bytes).toString('hex');
};

/** Lowercase hex infohash of a magnet URI, or null. */
const magnetInfoHash = (uri) => {
    let params;
    try {
        const u = new URL(uri);
        if (u.protocol !== 'magnet:') return null;
        params = u.searchParams;
    } catch {
        return null;
    }
    for (const xt of params.getAll('xt')) {
        const h = /^urn:btih:([0-9a-z]+)$/i.exec(xt)?.[1];
        if (!h) continue;
        if (/^[0-9a-f]{40}$/i.test(h)) return h.toLowerCase();
        if (/^[a-z2-7]{32}$/i.test(h)) return base32ToHex(h);
    }
    return null;
};

const pad2 = (n) => String(n).padStart(2, '0');

/**
 * Which file to play: the addon-provided index when it is a video in range,
 * then an SxxEyy / NxNN filename match, then the largest video.
 */
const pickIndex = (files, fileIdx, season = 0, episode = 0) => {
    if (Number.isInteger(fileIdx) && fileIdx >= 0 && fileIdx < files.length && isVideo(files[fileIdx].name)) {
        return fileIdx;
    }

    if (season > 0 && episode > 0) {
        const needles = [`s${pad2(season)}e${pad2(episode)}`, `${season}x${pad2(episode)}`];
        for (const [i, f] of files.entries()) {
            if (!isVideo(f.name)) continue;
            const compact = f.name.toLowerCase().replace(/[ ._-]/g, '');
            if (needles.some((n) => compact.includes(n))) return i;
        }
    }

    let idx = -1;
    let largest = 0;
    for (const [i, f] of files.entries()) {
        if (!isVideo(f.name)) continue;
        if (idx === -1 || f.length > largest) {
            idx = i;
            largest = f.length;
        }
    }
    if (idx === -1) throw new Error('torrent contains no supported video files');
    return idx;
};

const EPISODE_TAG = /s(\d{1,2})e(\d{1,3})/i;
const stripExt = (name) => String(name).slice(0, String(name).length - extOf(name).length);

/**
 * Subtitle files of a torrent that belong with video `videoIdx`, best first:
 * same base name as the video, then the episode's SxxEyy, then a sibling or
 * Subs/ folder. Subtitles tagged with another episode are left out; a torrent
 * with a single video keeps all of its subtitles.
 */
const pickSubtitles = (files, videoIdx, season = 0, episode = 0) => {
    const video = files[videoIdx];
    if (!video) return [];
    const videoPath = String(video.name).toLowerCase();
    const videoBase = path.posix.basename(stripExt(videoPath));
    const videoDir = path.posix.dirname(videoPath);
    const singleVideo = files.filter((f) => isVideo(f.name)).length === 1;
    const needle = season > 0 && episode > 0 ? `s${pad2(season)}e${pad2(episode)}` : null;

    const ranked = [];
    for (const [idx, f] of files.entries()) {
        if (!isSubtitle(f.name) || f.length > MAX_SUBTITLE_BYTES) continue;
        const name = String(f.name).toLowerCase();
        const compact = name.replace(/[ ._-]/g, '');
        const tag = EPISODE_TAG.exec(compact);
        if (needle && tag && `s${pad2(Number(tag[1]))}e${pad2(Number(tag[2]))}` !== needle) continue;

        let score = 0;
        if (path.posix.basename(stripExt(name)).startsWith(videoBase)) score += 4;
        if (needle && compact.includes(needle)) score += 2;
        const dir = path.posix.dirname(name);
        if (dir === videoDir || dir.startsWith(`${videoDir}/`) || path.posix.basename(dir).startsWith(videoBase)) score += 1;
        if (score === 0 && !singleVideo) continue;
        ranked.push({ idx, name: f.name, score });
    }
    return ranked.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, 30)
        .map(({ idx, name }) => ({ idx, name }));
};

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

let clientPromise = null;
/** infohash -> { torrent, lastUsed, readers } */
const active = new Map();
let reaper = null;

const getClient = () => {
    clientPromise ??= (async () => {
        await fs.mkdir(CACHE_DIR, { recursive: true });
        // webtorrent is ESM-only; loaded on first use so the server starts
        // (and tests run) without touching it
        const { default: WebTorrent } = await import('webtorrent');
        const client = new WebTorrent({ torrentPort: Number(process.env.CINEMA_TORRENT_PORT) || 0 });
        // An unhandled 'error' event would crash the process
        client.on('error', (err) => console.error('[Cinema] torrent client error:', errMsg(err)));
        reaper = setInterval(reapIdle, 60_000);
        reaper.unref();
        return client;
    })().catch((err) => {
        clientPromise = null;
        throw new Error(`start torrent client: ${errMsg(err)}`, { cause: err });
    });
    return clientPromise;
};

const dropTorrent = (infoHash) => {
    const entry = active.get(infoHash);
    if (!entry) return;
    active.delete(infoHash);
    console.log(`[Cinema] Dropping torrent ${infoHash}`);
    entry.torrent.destroy({ destroyStore: true }, () => {});
};

function reapIdle() {
    const now = Date.now();
    for (const [hash, entry] of active) {
        if (entry.readers === 0 && now - entry.lastUsed > IDLE_MS) dropTorrent(hash);
    }
}

/** Keep at most MAX_TORRENTS: evict the least recently used idle ones. */
const enforceLimit = (keep) => {
    const idle = [...active.entries()]
        .filter(([hash, e]) => hash !== keep && e.readers === 0)
        .sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    while (active.size > MAX_TORRENTS && idle.length) dropTorrent(idle.shift()[0]);
};

const waitForMetadata = (torrent, timeoutMs) => {
    if (torrent.files?.length > 0) return Promise.resolve();
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => done(new Error('timed out fetching torrent metadata (no peers?)')), timeoutMs);
        const onMetadata = () => done();
        const onError = (err) => done(new Error(`add magnet: ${errMsg(err)}`, { cause: err }));
        const onClose = () => done(new Error('torrent was closed'));
        function done(err) {
            clearTimeout(timer);
            torrent.off('metadata', onMetadata);
            torrent.off('ready', onMetadata);
            torrent.off('error', onError);
            torrent.off('close', onClose);
            err ? reject(err) : resolve();
        }
        torrent.once('metadata', onMetadata);
        torrent.once('ready', onMetadata);
        torrent.once('error', onError);
        torrent.once('close', onClose);
    });
};

/** hash → in-flight ensureTorrent, so concurrent requests share one torrent. */
const pending = new Map();

/** Adds (or reuses) a torrent and waits for its file list. */
const ensureTorrent = async (magnetURI) => {
    const hash = magnetInfoHash(magnetURI);
    if (!hash) throw new Error('invalid magnet link');

    let load = pending.get(hash);
    if (!load) {
        load = loadTorrent(hash, magnetURI).finally(() => pending.delete(hash));
        pending.set(hash, load);
    }
    return load;
};

const loadTorrent = async (hash, magnetURI) => {
    let entry = active.get(hash);
    if (!entry) {
        const client = await getClient();
        let torrent = client.torrents.find((t) => t.infoHash === hash);
        if (!torrent) {
            // deselect: download only the pieces readers request
            torrent = client.add(magnetURI, { path: CACHE_DIR, deselect: true });
            torrent.on('error', (err) => {
                console.error(`[Cinema] torrent ${hash} error:`, errMsg(err));
                active.delete(hash);
            });
        }
        entry = { torrent, lastUsed: Date.now(), readers: 0 };
        active.set(hash, entry);
        enforceLimit(hash);
    }
    entry.lastUsed = Date.now();

    try {
        await waitForMetadata(entry.torrent, METADATA_TIMEOUT_MS);
    } catch (err) {
        dropTorrent(hash);
        throw err;
    }
    return { hash, entry };
};

/** Piece indexes covering bytes [start, end] of a file. */
const piecesFor = (torrent, file, start, end) => {
    const offset = file.offset ?? 0;
    return [Math.floor((offset + start) / torrent.pieceLength), Math.floor((offset + end) / torrent.pieceLength)];
};

/** Start downloading the head and tail of a file (see PREFETCH_*). */
const prefetch = (torrent, file) => {
    if (!torrent.pieceLength || !file.length || typeof torrent.select !== 'function') return;
    const ranges = [
        [0, Math.min(file.length, PREFETCH_HEAD_BYTES) - 1],
        [Math.max(0, file.length - PREFETCH_TAIL_BYTES), file.length - 1],
    ];
    for (const [start, end] of ranges) {
        const [first, last] = piecesFor(torrent, file, start, end);
        torrent.critical(first, Math.min(last, first + URGENT_PIECES - 1));
        torrent.select(first, last, 1);
    }
};

/**
 * Adds a magnet, waits for metadata and picks the video file to play.
 * Returns what the room needs to point players at the stream.
 */
const prepare = async (magnetURI, { fileIdx, season = 0, episode = 0 } = {}) => {
    const { hash, entry } = await ensureTorrent(magnetURI);
    const files = entry.torrent.files;
    const idx = pickIndex(files.map((f) => ({ name: f.path || f.name, length: f.length })), fileIdx, season, episode);
    const file = files[idx];
    prefetch(entry.torrent, file);
    return {
        infoHash: hash,
        fileIdx: idx,
        fileName: file.name,
        size: file.length,
        mime: mimeOf(file.name),
    };
};

/** The active entry for a torrent, re-adding it from its magnet if it was reaped. null = unknown torrent. */
const entryFor = async (hash, magnetFor) => {
    const entry = active.get(hash);
    if (entry?.torrent.files?.length) return entry;
    const magnet = await magnetFor(hash);
    if (!magnet) return null;
    return (await ensureTorrent(magnet)).entry;
};

/**
 * Express handler body for /api/cinema/stream/:infoHash/:idx/:name.
 * `magnetFor(hash)` recovers the magnet of a torrent that was reaped (or of a
 * room that outlived a server restart) so it can be re-added on demand.
 */
const serve = async (req, res, { infoHash, idx, magnetFor }) => {
    const hash = String(infoHash).toLowerCase();
    if (!/^[0-9a-f]{40}$/.test(hash) || !/^\d+$/.test(String(idx))) {
        return res.status(404).type('text').send('not found');
    }

    let entry;
    try {
        entry = await entryFor(hash, magnetFor);
    } catch (err) {
        return res.status(504).type('text').send(errMsg(err));
    }
    if (!entry) return res.status(404).type('text').send('not found');

    const t = entry.torrent;
    const fileIdx = Number(idx);
    if (fileIdx >= t.files.length) return res.status(404).type('text').send('not found');
    const f = t.files[fileIdx];
    const size = f.length;

    res.set({
        'Accept-Ranges': 'bytes',
        'Content-Type': mimeOf(f.name),
        'Cache-Control': 'no-store',
    });

    const range = parseRange(req.headers.range, size);
    if (range === 'unsatisfiable') {
        res.status(416).set('Content-Range', `bytes */${size}`).end();
        return;
    }

    const start = range?.start ?? 0;
    const end = range?.end ?? size - 1;
    res.set('Content-Length', String(Math.max(0, end - start + 1)));
    if (range) res.set('Content-Range', `bytes ${start}-${end}/${size}`);
    res.status(range ? 206 : 200);

    if (req.method === 'HEAD' || size === 0) {
        res.end();
        return;
    }

    // Fetch what the player is waiting on before anything else
    if (t.pieceLength && typeof t.critical === 'function') {
        const [first, last] = piecesFor(t, f, start, end);
        t.critical(first, Math.min(last, first + URGENT_PIECES - 1));
    }

    entry.readers += 1;
    entry.lastUsed = Date.now();
    try {
        // pipeline() destroys the torrent stream when the player goes away
        await pipeline(f.createReadStream({ start, end }), res);
    } catch {
        // client disconnected / seeked elsewhere
    } finally {
        entry.readers -= 1;
        entry.lastUsed = Date.now();
    }
};

/** Subtitle files that go with a playing video (see pickSubtitles); [] when the torrent isn't active. */
const subtitleFiles = (infoHash, videoIdx, season = 0, episode = 0) => {
    const t = active.get(String(infoHash).toLowerCase())?.torrent;
    if (!t?.files?.length) return [];
    return pickSubtitles(t.files.map((f) => ({ name: f.path || f.name, length: f.length })), videoIdx, season, episode);
};

/** Reads a subtitle file out of a torrent (downloading its pieces). null = no such subtitle. */
const readSubtitle = async (infoHash, idx, { magnetFor }) => {
    const hash = String(infoHash).toLowerCase();
    if (!/^[0-9a-f]{40}$/.test(hash) || !Number.isInteger(idx) || idx < 0) return null;
    const entry = await entryFor(hash, magnetFor);
    const f = entry?.torrent.files[idx];
    if (!f || !isSubtitle(f.name) || f.length > MAX_SUBTITLE_BYTES) return null;

    entry.lastUsed = Date.now();
    const stream = f.createReadStream();
    const timer = setTimeout(() => stream.destroy(new Error('timed out reading subtitle from the swarm')), 30_000);
    try {
        const chunks = [];
        for await (const chunk of stream) chunks.push(chunk);
        return Buffer.concat(chunks);
    } finally {
        clearTimeout(timer);
    }
};

/** Download stats for the room UI. */
const stats = (infoHash) => {
    const t = active.get(String(infoHash).toLowerCase())?.torrent;
    if (!t) return null;
    return {
        peers: t.numPeers ?? 0,
        downloadSpeed: Math.round(t.downloadSpeed ?? 0),
        uploadSpeed: Math.round(t.uploadSpeed ?? 0),
        downloaded: t.downloaded ?? 0,
    };
};

module.exports = {
    VIDEO_MIME,
    isVideo,
    isSubtitle,
    mimeOf,
    parseRange,
    magnetInfoHash,
    pickIndex,
    pickSubtitles,
    subtitleFiles,
    readSubtitle,
    prepare,
    serve,
    stats,
};
