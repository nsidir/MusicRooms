const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const path = require('path');
const { root, fakeIo, fakeSocket, videoId } = require('./helpers');

const AUDIO = Buffer.alloc(4096, 0).map((_, i) => i % 256);

// A fake analysis service serving /audio/:id with Range support, plus failures
const seen = [];
const upstream = http.createServer((req, res) => {
    const id = req.url.split('/').pop();
    seen.push({ url: req.url, range: req.headers.range });
    const fail = (status, detail) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ detail }));
    };
    if (id === 'tooLongVide') return fail(422, 'Video is too long to analyse');
    if (id === 'brokenVideo') return fail(502, 'Download failed');
    if (id === 'slowStreamX') {
        // Sends headers and a first chunk, then stalls until the proxy aborts
        res.writeHead(200, { 'content-type': 'audio/mp4', 'content-length': '1000000' });
        res.write(Buffer.alloc(1000));
        req.on('close', () => { seen.push({ aborted: id }); });
        return;
    }
    const base = { 'content-type': 'audio/mp4', 'accept-ranges': 'bytes', etag: '"abc"' };
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    if (m) {
        const start = Number(m[1]);
        const end = m[2] ? Number(m[2]) : AUDIO.length - 1;
        if (start >= AUDIO.length) {
            res.writeHead(416, { 'content-range': `bytes */${AUDIO.length}`, 'content-type': 'text/plain' });
            return res.end();
        }
        res.writeHead(206, { ...base, 'content-range': `bytes ${start}-${end}/${AUDIO.length}`, 'content-length': end - start + 1 });
        return res.end(AUDIO.subarray(start, end + 1));
    }
    res.writeHead(200, { ...base, 'content-length': AUDIO.length });
    res.end(AUDIO);
});

// The proxy, mounted on a plain HTTP server like the Express route does
let proxyBase;
let analysis;
const proxy = http.createServer((req, res) => analysis.proxyAudio(req.url.split('/').pop(), req, res));

const load = () => {
    delete require.cache[require.resolve(path.join(root, 'services/analysisService'))];
    return require(path.join(root, 'services/analysisService'));
};

before(async () => {
    await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
    await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
    proxyBase = `http://127.0.0.1:${proxy.address().port}/api/audio`;
});
after(() => {
    upstream.close();
    proxy.close();
});

const enable = () => {
    process.env.ANALYSIS_SERVICE_URL = `http://127.0.0.1:${upstream.address().port}`;
    analysis = load();
};
const disable = () => {
    delete process.env.ANALYSIS_SERVICE_URL;
    analysis = load();
};

test('503 when the analysis service is not configured', async () => {
    disable();
    const res = await fetch(`${proxyBase}/aaaaaaaaaaa`);
    assert.equal(res.status, 503);
    assert.ok((await res.json()).error);
});

test('400 for invalid ids, without an upstream request', async () => {
    enable();
    const before = seen.length;
    const res = await fetch(`${proxyBase}/not-an-id`);
    assert.equal(res.status, 400);
    assert.equal(seen.length, before);
});

test('full responses stream through with headers and caching', async () => {
    enable();
    const res = await fetch(`${proxyBase}/aaaaaaaaaaa`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'audio/mp4');
    assert.equal(res.headers.get('content-length'), String(AUDIO.length));
    assert.equal(res.headers.get('accept-ranges'), 'bytes');
    assert.equal(res.headers.get('cache-control'), 'public, max-age=86400');
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), AUDIO);
    assert.equal(seen.at(-1).url, '/audio/aaaaaaaaaaa');
});

test('Range is forwarded and 206 comes back with Content-Range', async () => {
    enable();
    const res = await fetch(`${proxyBase}/aaaaaaaaaaa`, { headers: { Range: 'bytes=100-199' } });
    assert.equal(res.status, 206);
    assert.equal(seen.at(-1).range, 'bytes=100-199');
    assert.equal(res.headers.get('content-range'), `bytes 100-199/${AUDIO.length}`);
    assert.equal(res.headers.get('content-length'), '100');
    assert.equal(res.headers.get('content-type'), 'audio/mp4');
    assert.equal(res.headers.get('cache-control'), 'public, max-age=86400');
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), AUDIO.subarray(100, 200));
});

test('unsatisfiable ranges pass through as 416', async () => {
    enable();
    const res = await fetch(`${proxyBase}/aaaaaaaaaaa`, { headers: { Range: 'bytes=99999-' } });
    assert.equal(res.status, 416);
    assert.equal(res.headers.get('content-range'), `bytes */${AUDIO.length}`);
    assert.equal(res.headers.get('cache-control'), null);
});

test('upstream errors keep their status and detail', async () => {
    enable();
    let res = await fetch(`${proxyBase}/tooLongVide`);
    assert.equal(res.status, 422);
    assert.deepEqual(await res.json(), { error: 'Video is too long to analyse' });
    res = await fetch(`${proxyBase}/brokenVideo`);
    assert.equal(res.status, 502);
    assert.deepEqual(await res.json(), { error: 'Download failed' });
});

test('502 when the analysis service is unreachable', async () => {
    const port = await new Promise(resolve => {
        const s = http.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
    });
    process.env.ANALYSIS_SERVICE_URL = `http://127.0.0.1:${port}`;
    analysis = load();
    const res = await fetch(`${proxyBase}/aaaaaaaaaaa`);
    assert.equal(res.status, 502);
    assert.ok((await res.json()).error);
});

test('a client disconnect aborts the upstream request', async () => {
    enable();
    await new Promise((resolve, reject) => {
        const req = http.get(`${proxyBase}/slowStreamX`, (res) => {
            assert.equal(res.statusCode, 200);
            res.once('data', () => req.destroy());
        });
        req.on('error', () => {});
        req.on('close', resolve);
        setTimeout(() => reject(new Error('timeout')), 2000);
    });
    for (let i = 0; i < 50 && !seen.some(s => s.aborted === 'slowStreamX'); i++) {
        await new Promise(r => setTimeout(r, 20));
    }
    assert.ok(seen.some(s => s.aborted === 'slowStreamX'));
});

test('room_state broadcasts say whether audio is available', async () => {
    disable(); // the controller picks up this instance (and skips background analysis)
    const ctl = require(path.join(root, 'controllers/roomController'));
    const rs = require(path.join(root, 'services/roomService'));
    const io = fakeIo();
    await rs.createRoom('audio-room', 'dj', 'Room', 'default');
    await ctl.handlePlayVideo(io, fakeSocket('dj'), { roomId: 'audio-room', videoId: videoId() });
    const state = io.lastRoomState();
    assert.equal(state.audioAvailable, false);
    // emit-time only: not persisted with the room
    assert.equal((await rs.getRoom('audio-room')).audioAvailable, undefined);
});
