/// <reference types="node" />
/** Offline downloads: the saved-songs list. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DownloadedTrack, formatSize, nextIndex, parseLibrary, withoutTrack, withTrack } from '../systems/offline/library';

const track = (videoId: string, title = videoId): DownloadedTrack =>
    ({ videoId, title, audio: `file:///d/${videoId}.m4a`, thumbnail: null, size: 1, savedAt: 0 });

test('withTrack: newest first, a re-download replaces the old entry', () => {
    const list = withTrack(withTrack([], track('a')), track('b'));
    assert.deepEqual(list.map(t => t.videoId), ['b', 'a']);
    const again = withTrack(list, track('a', 'A2'));
    assert.deepEqual(again.map(t => t.title), ['A2', 'b']);
});

test('withoutTrack removes by id', () => {
    assert.deepEqual(withoutTrack([track('a'), track('b')], 'a').map(t => t.videoId), ['b']);
});

test('parseLibrary: tolerates missing, broken and malformed data', () => {
    assert.deepEqual(parseLibrary(null), []);
    assert.deepEqual(parseLibrary('not json'), []);
    assert.deepEqual(parseLibrary('{"a":1}'), []);
    const raw = JSON.stringify([track('a'), { videoId: 'b' }, null]);
    assert.deepEqual(parseLibrary(raw).map(t => t.videoId), ['a']);
});

test('nextIndex wraps round, -1 when empty', () => {
    assert.equal(nextIndex(3, 0), 1);
    assert.equal(nextIndex(3, 2), 0);
    assert.equal(nextIndex(0, 0), -1);
});

test('formatSize in MB', () => {
    assert.equal(formatSize(4.2 * 1024 * 1024), '4.2 MB');
});
