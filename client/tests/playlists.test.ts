/// <reference types="node" />
/** Offline playlists, phone-side YouTube search, and the server-down check. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    addSong, isLocalSong, markSynced, profileSongs, titleFromFileName, needsSync, newPlaylist, parsePlaylists, PLAYLIST_MAX_SONGS, prevIndex, removeSong, renamePlaylist, setLinked,
} from '../systems/offline/library';
import { parseSearchResults, youtubeIdFrom } from '../systems/stream/search';
import { gatewayDown } from '../services/serverErrors';

const song = (videoId: string) => ({ videoId, title: `Song ${videoId}` });

test('a new playlist is empty, unlinked, and named', () => {
    const p = newPlaylist('p1', '  Road trip ', 5);
    assert.equal(p.name, 'Road trip');
    assert.deepEqual(p.songs, []);
    assert.equal(p.linked, false);
    assert.equal(newPlaylist('p2', '   ', 5).name, 'New playlist');
});

test('songs are added once, in order, up to the limit', () => {
    let p = newPlaylist('p', 'x', 0);
    p = addSong(addSong(addSong(p, song('a'), 1), song('b'), 2), song('a'), 3);
    assert.deepEqual(p.songs.map(s => s.videoId), ['a', 'b']);
    assert.equal(p.updatedAt, 2, 'a duplicate changes nothing');
    let full = newPlaylist('f', 'full', 0);
    for (let i = 0; i < PLAYLIST_MAX_SONGS; i++) full = addSong(full, song(String(i)), 1);
    assert.equal(addSong(full, song('extra'), 2).songs.length, PLAYLIST_MAX_SONGS);
});

test('removing and renaming mark the playlist changed; a blank name is ignored', () => {
    const p = { ...addSong(newPlaylist('p', 'x', 0), song('a'), 1), dirty: false };
    assert.equal(removeSong(p, 'a', 2).songs.length, 0);
    assert.equal(removeSong(p, 'a', 2).dirty, true);
    assert.equal(renamePlaylist(p, 'New', 3).name, 'New');
    assert.equal(renamePlaylist(p, '  ', 3), p);
});

test('only linked playlists with unsent changes need a sync', () => {
    const p = newPlaylist('p', 'x', 0);
    assert.equal(needsSync(p), false, 'not linked');
    const linked = setLinked(p, true);
    assert.equal(needsSync(linked), true, 'never sent');
    const synced = markSynced(linked, 'srv1', 0);
    assert.equal(synced.serverId, 'srv1');
    assert.equal(needsSync(synced), false);
    assert.equal(needsSync(addSong(synced, song('a'), 1)), true, 'changed after the sync');
    assert.equal(needsSync(setLinked(synced, false)), false, 'unlinked');
});

test('an edit made while a sync was in flight stays unsent', () => {
    const p = { ...setLinked(newPlaylist('p', 'x', 0), true), updatedAt: 10 };
    assert.equal(markSynced(p, 's', 5).dirty, true);
    assert.equal(markSynced(p, 's', 10).dirty, false);
});

test('stored playlists: bad data is dropped, not fatal', () => {
    assert.deepEqual(parsePlaylists('nope'), []);
    assert.deepEqual(parsePlaylists('{}'), []);
    const [p] = parsePlaylists(JSON.stringify([{ id: 'a', name: 'A', songs: [song('x'), { bad: 1 }], linked: 1 }, { id: 1 }]));
    assert.deepEqual(p.songs, [song('x')]);
    assert.equal(p.linked, true);
    assert.equal(p.serverId, null);
    assert.equal(p.dirty, true);
});

test('prevIndex wraps round to the last track', () => {
    assert.equal(prevIndex(3, 0), 2);
    assert.equal(prevIndex(3, 2), 1);
    assert.equal(prevIndex(0, 0), -1);
});

test('search results: videos with a length, in order, once each', () => {
    const video = (videoId: string, length?: string) => ({
        videoRenderer: {
            videoId,
            title: { runs: [{ text: 'Song ' }, { text: videoId }] },
            ownerText: { runs: [{ text: 'Artist' }] },
            ...(length ? { lengthText: { simpleText: length } } : {}),
        },
    });
    const response = { contents: { sections: [video('aaaaaaaaaaa', '3:45'), { shelf: [video('bbbbbbbbbbb'), video('ccccccccccc', '1:02:03')] }, video('aaaaaaaaaaa', '3:45')] } };
    assert.deepEqual(parseSearchResults(response), [
        { videoId: 'aaaaaaaaaaa', title: 'Song aaaaaaaaaaa', channel: 'Artist', duration: '3:45' },
        { videoId: 'ccccccccccc', title: 'Song ccccccccccc', channel: 'Artist', duration: '1:02:03' },
    ]);
    assert.deepEqual(parseSearchResults(null), []);
});

test('youtubeIdFrom reads links and bare ids', () => {
    for (const link of [
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        'https://youtube.com/watch?list=x&v=dQw4w9WgXcQ&t=3',
        'https://youtu.be/dQw4w9WgXcQ?si=abc',
        'https://music.youtube.com/watch?v=dQw4w9WgXcQ',
        'https://www.youtube.com/shorts/dQw4w9WgXcQ',
        ' dQw4w9WgXcQ ',
    ]) assert.equal(youtubeIdFrom(link), 'dQw4w9WgXcQ', link);
    assert.equal(youtubeIdFrom('daft punk'), null);
});

test('proxy errors for a down server count as unreachable; 503 does not', () => {
    for (const s of [502, 504, 521, 522, 523, 530]) assert.equal(gatewayDown(s), true, String(s));
    for (const s of [200, 404, 500, 503]) assert.equal(gatewayDown(s), false, String(s));
});

test('songs from the phone\'s files: titled from the file name, kept off the profile', () => {
    assert.equal(titleFromFileName('My_Song - Live.mp3'), 'My Song - Live');
    assert.equal(titleFromFileName('track.flac'), 'track');
    assert.equal(titleFromFileName('.mp3'), 'Untitled');
    assert.equal(isLocalSong('local-abc'), true);
    assert.equal(isLocalSong('dQw4w9WgXcQ'), false);
    assert.deepEqual(profileSongs([song('local-x'), song('dQw4w9WgXcQ')]).map(s => s.videoId), ['dQw4w9WgXcQ']);
});
