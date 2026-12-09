const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const path = require('path');
const { root } = require('./helpers');

// A fake analysis service: counts requests, fails for one id
let hits = 0;
const server = http.createServer((req, res) => {
    hits++;
    const id = req.url.split('/').pop();
    setTimeout(() => {
        res.setHeader('content-type', 'application/json');
        if (id === 'tooLongVide') {
            res.statusCode = 422;
            return res.end(JSON.stringify({ detail: 'Video is too long to analyse' }));
        }
        res.end(JSON.stringify({
            videoId: id, duration: 10, audioStart: 0.2, audioEnd: 9.5, bpm: 120, beatOffset: 0.1, key: 'Am',
            waveform: { pps: 10, peaks: [], low: [], high: [] }
        }));
    }, 50);
});

let analysis;
before(async () => {
    await new Promise(resolve => server.listen(0, resolve));
    process.env.ANALYSIS_SERVICE_URL = `http://127.0.0.1:${server.address().port}`;
    analysis = require(path.join(root, 'services/analysisService'));
});
after(() => server.close());

test('concurrent requests for one video share a single analysis', async () => {
    const [a, b] = await Promise.all([analysis.analyzeVideo('aaaaaaaaaaa'), analysis.analyzeVideo('aaaaaaaaaaa')]);
    assert.equal(hits, 1);
    assert.equal(a.bpm, 120);
    assert.equal(a, b);
});

test('results are cached', async () => {
    const before = hits;
    await analysis.analyzeVideo('aaaaaaaaaaa');
    assert.equal(hits, before);
});

test('summaries carry only what travels in room_state', async () => {
    const full = await analysis.analyzeVideo('aaaaaaaaaaa');
    assert.deepEqual(analysis.summarize(full), {
        duration: 10, audioStart: 0.2, audioEnd: 9.5, bpm: 120, beatOffset: 0.1, key: 'Am'
    });
});

test('failures are cached and reported, not retried immediately', async () => {
    assert.equal(await analysis.analyzeVideo('tooLongVide'), null);
    assert.equal((await analysis.getCachedAnalysis('tooLongVide')).error, 'Video is too long to analyse');
    const before = hits;
    await analysis.analyzeVideo('tooLongVide');
    assert.equal(hits, before);
});

test('invalid ids are rejected without a request', async () => {
    const before = hits;
    assert.equal(await analysis.analyzeVideo('not-an-id'), null);
    assert.equal(hits, before);
});
