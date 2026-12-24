/// <reference types="node" />
/** Playlist links pasted into the song box. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractPlaylistId } from '../systems/room/playlistLink';

const ID = '37i9dQZF1DXcBWIGoYBM5M';

test('Spotify playlists and albums, however they are shared', () => {
    for (const link of [
        `https://open.spotify.com/playlist/${ID}`, `  open.spotify.com/playlist/${ID}?si=abc123&pi=x `,
        `https://open.spotify.com/intl-de/playlist/${ID}?si=1`, `https://open.spotify.com/embed/playlist/${ID}`, `spotify:playlist:${ID}`,
    ]) assert.equal(extractPlaylistId(link), `spotify:playlist:${ID}`, link);
    assert.equal(extractPlaylistId(`https://open.spotify.com/album/${ID}`), `spotify:album:${ID}`);
});

test('YouTube playlists still work', () => {
    assert.equal(extractPlaylistId('https://www.youtube.com/playlist?list=PL_a-1'), 'PL_a-1');
    assert.equal(extractPlaylistId('https://music.youtube.com/playlist?list=OLAK5uy&feature=share'), 'OLAK5uy');
});

test('anything else is not a playlist', () => {
    for (const text of ['', 'some song', 'spotify playlist', `https://open.spotify.com/track/${ID}`, 'https://open.spotify.com/playlist/short', `https://open.spotify.com/playlist/${ID}x`, 'https://example.com/?list=PL1'])
        assert.equal(extractPlaylistId(text), null, text);
});
