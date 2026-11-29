const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { root, fakeIo, fakeSocket, videoId } = require('./helpers');

process.env.CINEMA_ENABLED = 'true';

const rs = require(path.join(root, 'services/roomService'));
const ctl = require(path.join(root, 'controllers/roomController'));
const engine = require(path.join(root, 'services/cinema/torrentEngine'));
const catalog = require(path.join(root, 'services/cinema/catalogService'));
const { magnetFromStream, pathEscape, normalizeBaseURL } = require(path.join(root, 'services/cinema/stremio'));

const HASH = '08ada5a7a6183aae1e09d831df6748d566095a10';

// --- Pure helpers ---

test('parseRange handles open, closed, suffix and bad ranges', () => {
    assert.equal(engine.parseRange(undefined, 100), null);
    assert.deepEqual(engine.parseRange('bytes=0-', 100), { start: 0, end: 99 });
    assert.deepEqual(engine.parseRange('bytes=10-19', 100), { start: 10, end: 19 });
    assert.deepEqual(engine.parseRange('bytes=90-500', 100), { start: 90, end: 99 });
    assert.deepEqual(engine.parseRange('bytes=-10', 100), { start: 90, end: 99 });
    assert.equal(engine.parseRange('bytes=100-', 100), 'unsatisfiable');
    assert.equal(engine.parseRange('bytes=20-10', 100), 'unsatisfiable');
    assert.equal(engine.parseRange('bytes=0-1,5-6', 100), null);
});

test('magnetInfoHash reads hex and base32 infohashes', () => {
    assert.equal(engine.magnetInfoHash(`magnet:?xt=urn:btih:${HASH.toUpperCase()}&dn=x`), HASH);
    // base32 of the same 20 bytes
    const b32 = 'BCW2LJ5GDA5K4HQJ3AY56Z2I2VTASWQQ';
    assert.equal(engine.magnetInfoHash(`magnet:?xt=urn:btih:${b32}`), HASH);
    assert.equal(engine.magnetInfoHash('https://example.com'), null);
    assert.equal(engine.magnetInfoHash('not a url'), null);
});

test('pickIndex prefers a valid fileIdx, then SxxEyy, then the largest video', () => {
    const files = [
        { name: 'Show/sample.mkv', length: 10 },
        { name: 'Show/Show.S01E01.mkv', length: 500 },
        { name: 'Show/Show.S01E02.1080p.mkv', length: 400 },
        { name: 'Show/info.nfo', length: 1 },
    ];
    assert.equal(engine.pickIndex(files, 0), 0);
    assert.equal(engine.pickIndex(files, 3, 1, 2), 2); // index points at a non-video
    assert.equal(engine.pickIndex(files, undefined, 1, 2), 2);
    assert.equal(engine.pickIndex(files, 99), 1); // out of range → largest
    assert.throws(() => engine.pickIndex([{ name: 'a.txt', length: 1 }]), /no supported video/);
});

test('magnetFromStream builds a magnet with name and trackers', () => {
    const magnet = magnetFromStream({
        infoHash: HASH.toUpperCase(),
        behaviorHints: { filename: 'Sintel.mp4' },
        sources: ['tracker:udp://tracker.example:1337/announce', 'dht:abc'],
    });
    assert.match(magnet, new RegExp(`^magnet:\\?xt=urn:btih:${HASH}&dn=Sintel\\.mp4&tr=udp`));
    assert.ok(!magnet.includes('dht'));
    assert.equal(magnetFromStream({ url: 'https://x' }), null);
});

test('stremio URL helpers', () => {
    assert.equal(pathEscape('tt0944947:1:2'), 'tt0944947:1:2');
    assert.equal(pathEscape('a b/c'), 'a%20b%2Fc');
    assert.equal(normalizeBaseURL('https://torrentio.strem.fun/manifest.json'), 'https://torrentio.strem.fun');
});

test('normalizeStream parses torrentio titles', () => {
    const s = catalog.normalizeStream({
        name: 'Torrentio\n1080p',
        title: 'Sintel.2010.1080p.WEB\nMulti Audio / 🇬🇧 / 🇫🇷\n👤 152 💾 1.5 GB ⚙️ YTS',
        infoHash: HASH,
        fileIdx: 1,
        behaviorHints: { filename: 'Sintel.2010.1080p.mp4' },
    });
    assert.equal(s.quality, '1080p');
    assert.equal(s.seeders, 152);
    assert.equal(s.size, 1.5e9);
    assert.equal(s.source, 'YTS');
    assert.equal(s.name, 'Sintel.2010.1080p.WEB');
    assert.equal(s.filename, 'Sintel.2010.1080p.mp4');
    assert.equal(s.compatibility, 'good');
    assert.ok(s.sources.length > 0, 'falls back to public trackers');

    const pack = catalog.normalizeStream({
        name: 'Torrentio\n4k',
        title: 'Show.S01.2160p\nShow.S01E02.mkv\n👤 8 💾 700 MB ⚙️ TPB',
        infoHash: HASH,
    });
    assert.equal(pack.filename, 'Show.S01E02.mkv');
    assert.equal(pack.compatibility, 'partial');
    const hevc = catalog.normalizeStream({ name: 'Torrentio\n4k', title: 'Show S01E02 2160p NF WEB-DL DDP5 1 H 265-XEBEC\n👤 21 💾 5.7 GB ⚙️ TPB', infoHash: HASH });
    assert.equal(hevc.compatibility, 'poor');
    assert.equal(catalog.normalizeStream({ url: 'https://x' }), null);
});

// --- Room flow ---

let roomCounter = 0;
const setupRoom = async () => {
    const roomId = `cinema-room-${++roomCounter}`;
    const io = fakeIo();
    const dj = fakeSocket('dj');
    await rs.createRoom(roomId, 'dj', 'Room', 'default');
    await rs.joinRoom(roomId, 'listener', 'listener');
    return { roomId, io, dj };
};

const request = (roomId, extra = {}) => ({
    roomId,
    title: 'Sintel',
    type: 'movie',
    imdbId: 'tt1727587',
    poster: 'https://images.example/poster.jpg',
    stream: { infoHash: HASH, fileIdx: 5, sources: ['tracker:udp://t.example:1/announce'], filename: 'Sintel.mp4', quality: '1080p' },
    ...extra,
});

const withPrepare = async (impl, fn) => {
    const real = engine.prepare;
    engine.prepare = impl;
    try {
        await fn();
    } finally {
        engine.prepare = real;
    }
};

const prepared = async () => ({ infoHash: HASH, fileIdx: 5, fileName: 'Sintel.mp4', size: 1000, mime: 'video/mp4' });

test('sanitizeCinemaRequest rejects bad hashes and cleans fields', () => {
    assert.equal(ctl.sanitizeCinemaRequest({ stream: { infoHash: 'nope' } }), null);
    const req = ctl.sanitizeCinemaRequest({
        title: 'Show', type: 'series', season: 1, episode: 2, imdbId: 'bad', poster: 'http://insecure/x.jpg',
        stream: { infoHash: HASH.toUpperCase(), sources: ['tracker:udp://a', 'javascript:alert(1)'] },
    });
    assert.equal(req.title, 'Show · S01E02');
    assert.equal(req.imdbId, null);
    assert.equal(req.poster, null);
    assert.equal(req.stream.infoHash, HASH);
    assert.deepEqual(req.stream.sources, ['tracker:udp://a']);
});

test('DJ puts a torrent on screen: paused cinema video, stream path, queue untouched', async () => {
    const { roomId, io, dj } = await setupRoom();
    await rs.addToQueue(roomId, videoId());

    await withPrepare(prepared, () => ctl.handleCinemaPlay(io, dj, request(roomId)));

    const room = io.lastRoomState();
    assert.equal(room.cinemaAvailable, true);
    assert.equal(room.currentVideo.kind, 'cinema');
    assert.equal(room.currentVideo.paused, true);
    assert.equal(room.currentVideo.title, 'Sintel');
    assert.equal(room.currentVideo.cinema.streamPath, `/api/cinema/stream/${HASH}/5/Sintel.mp4`);
    assert.equal(room.queue.length, 1);
    assert.deepEqual(rs.pendingAnalysis(await rs.getRoom(roomId)).length, 1, 'cinema video is never analysed');
});

test('only the DJ can start cinema; prepare failures are reported to the DJ', async () => {
    const { roomId, io, dj } = await setupRoom();
    const listener = fakeSocket('listener');

    await withPrepare(prepared, () => ctl.handleCinemaPlay(io, listener, request(roomId)));
    assert.equal(io.lastRoomState(), undefined);

    const djEmitted = [];
    const djSocket = fakeSocket('dj', djEmitted);
    await withPrepare(async () => { throw new Error('timed out'); }, () => ctl.handleCinemaPlay(io, djSocket, request(roomId)));
    assert.equal(io.lastRoomState(), undefined);
    assert.match(djEmitted.find(e => e.event === 'error_message').data.message, /timed out/);
    assert.ok(dj);
});

test('cinema shares the music timeline: resume, seek, and ending leaves cinema mode', async () => {
    const { roomId, io, dj } = await setupRoom();
    await rs.addToQueue(roomId, videoId());
    await withPrepare(prepared, () => ctl.handleCinemaPlay(io, dj, request(roomId)));

    await ctl.handleResumeVideo(io, dj, { roomId, position: 0 });
    assert.equal(io.lastRoomState().currentVideo.paused, false);
    await ctl.handleSeekVideo(io, dj, { roomId, position: 600 });
    assert.equal(io.lastRoomState().currentVideo.position, 600);
    assert.equal(io.lastRoomState().currentVideo.kind, 'cinema');

    // A stale "ended" for another video is ignored
    await ctl.handleVideoEnded(io, dj, { roomId, videoId: 'something-else' });
    assert.equal(io.lastRoomState().currentVideo.kind, 'cinema');

    await ctl.handleVideoEnded(io, dj, { roomId, videoId: io.lastRoomState().currentVideo.videoId });
    const room = io.lastRoomState();
    assert.equal(room.currentVideo, null);
    assert.equal(room.queue.length, 1, 'the music queue does not auto-advance');
});

test('cinema_stop clears a cinema video but never a music track', async () => {
    const { roomId, io, dj } = await setupRoom();
    await ctl.handlePlayVideo(io, dj, { roomId, videoId: videoId() });
    const before = io.emitted.length;
    await ctl.handleCinemaStop(io, dj, { roomId });
    assert.equal(io.emitted.length, before);

    await withPrepare(prepared, () => ctl.handleCinemaPlay(io, dj, request(roomId)));
    await ctl.handleCinemaStop(io, dj, { roomId });
    assert.equal(io.lastRoomState().currentVideo, null);
});
