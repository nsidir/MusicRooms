import test from 'node:test';
import assert from 'node:assert/strict';
import { pickStream, playerRequest, StreamUnavailableError } from '../systems/stream/youtube';

const NOW = 1_000_000;

const response = (streamingData: any, status = 'OK', reason?: string) => ({
    playabilityStatus: { status, ...(reason ? { reason } : {}) },
    streamingData,
});

const full = {
    expiresInSeconds: '21540',
    hlsManifestUrl: 'https://manifest.example/index.m3u8',
    formats: [{ itag: 18, url: 'https://gv.example/18' }],
    adaptiveFormats: [
        { itag: 137, url: 'https://gv.example/137' },
        { itag: 140, url: 'https://gv.example/140' },
        { itag: 251, url: 'https://gv.example/251' },
    ],
};

test('video rooms play the HLS manifest', () => {
    const s = pickStream(response(full), false, NOW);
    assert.equal(s.uri, 'https://manifest.example/index.m3u8');
    assert.equal(s.contentType, 'hls');
});

test('audio-only rooms play the m4a audio stream', () => {
    const s = pickStream(response(full), true, NOW);
    assert.equal(s.uri, 'https://gv.example/140');
    assert.equal(s.contentType, 'progressive');
});

test('without HLS: the muxed 360p file, then audio only', () => {
    const noHls = { ...full, hlsManifestUrl: undefined };
    assert.equal(pickStream(response(noHls), false, NOW).uri, 'https://gv.example/18');
    assert.equal(pickStream(response({ ...noHls, formats: [] }), false, NOW).uri, 'https://gv.example/140');
});

test('audio-only falls back to HLS when there is no m4a stream', () => {
    const s = pickStream(response({ ...full, adaptiveFormats: [] }), true, NOW);
    assert.equal(s.contentType, 'hls');
});

test('formats without a plain URL (ciphered) are skipped', () => {
    const ciphered = { adaptiveFormats: [{ itag: 140, signatureCipher: 's=x' }], formats: [{ itag: 18, signatureCipher: 's=y' }] };
    assert.throws(() => pickStream(response(ciphered), true, NOW), StreamUnavailableError);
});

test('an unplayable video throws with YouTube\'s reason', () => {
    assert.throws(
        () => pickStream(response(undefined, 'LOGIN_REQUIRED', 'Sign in to confirm your age'), false, NOW),
        (e: Error) => e instanceof StreamUnavailableError && e.message === 'Sign in to confirm your age'
    );
    assert.throws(() => pickStream({}, false, NOW), StreamUnavailableError);
});

test('stream expiry comes from the response, minus a safety margin', () => {
    const s = pickStream(response(full), false, NOW);
    assert.equal(s.expiresAt, NOW + 21540 * 1000 - 10 * 60_000);
    const fallback = pickStream(response({ ...full, expiresInSeconds: undefined }), false, NOW);
    assert.equal(fallback.expiresAt, NOW + 6 * 3600 * 1000 - 10 * 60_000);
});

test('the player request asks for the given video', () => {
    const req = playerRequest('dQw4w9WgXcQ');
    assert.equal(req.method, 'POST');
    assert.equal(JSON.parse(req.body).videoId, 'dQw4w9WgXcQ');
    assert.equal(req.headers['X-YouTube-Client-Name'], '101');
});
