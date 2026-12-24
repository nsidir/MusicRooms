const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { root, fakeIo, fakeSocket } = require('./helpers');

// YouTube Music: answers come from `results`, keyed by query
let results = {};
const searchFile = require.resolve(path.join(root, 'services/searchService'));
require.cache[searchFile] = { id: searchFile, filename: searchFile, loaded: true, exports: {
    searchTracks: async () => [],
    searchSongs: async (query) => {
        if (results[query] instanceof Error) throw results[query];
        return results[query] || [];
    }
} };

// Spotify's embed page, and videos YouTube won't let others play
let page = null;
const blocked = new Set();
const stubbed = global.fetch;
global.fetch = async (url, opts) => {
    if (String(url).startsWith('https://open.spotify.com/embed/')) {
        if (page instanceof Error) throw page;
        return { ok: true, status: 200, text: async () => page };
    }
    if ([...blocked].some(id => String(url).includes(id))) return { ok: false, status: 401 };
    return stubbed(url, opts);
};

const { parseUri, songsFromEmbed, matches } = require('../services/spotifyService');
const rs = require('../services/roomService');
const rc = require('../controllers/roomController');

const URI = 'spotify:playlist:37i9dQZF1DXcBWIGoYBM5M';
const embed = (trackList) => `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data: { entity: { trackList } } } } } })}</script></html>`;
const track = (title, subtitle = 'Ann', duration = 200000) => ({ entityType: 'track', title, subtitle, duration });
const hit = (videoId, name, duration = 200) => ({ videoId, name, duration });

beforeEach(() => { results = {}; page = null; blocked.clear(); });

test('only playlist and album URIs are taken', () => {
    assert.deepEqual(parseUri(URI), { type: 'playlist', id: '37i9dQZF1DXcBWIGoYBM5M' });
    for (const bad of ['PL123', 'spotify:track:37i9dQZF1DXcBWIGoYBM5M', 'spotify:playlist:../../x', `${URI}/x`, '']) assert.equal(parseUri(bad), null, bad);
});

test('the embed page: its songs, at most 100, and nothing else', () => {
    const songs = songsFromEmbed(embed([track('One', 'Ann,\u00a0Ben'), { entityType: 'episode', title: 'A podcast' }, track('')]));
    assert.deepEqual(songs, [{ title: 'One', artist: 'Ann, Ben', seconds: 200 }]);
    assert.equal(songsFromEmbed(embed(Array.from({ length: 130 }, (_, i) => track(`S${i}`)))).length, 100);
    assert.equal(songsFromEmbed('<html></html>'), null);
    assert.equal(songsFromEmbed(embed(undefined)), null);
});

test('a match has the same title and length, whatever is in brackets', () => {
    const song = { title: 'Café - 2011 Remaster', artist: 'Ann', seconds: 200 };
    const ids = matches(song, [hit('live', 'Cafe (Live)', 260), hit('other', 'Tea', 200), hit('right', 'Cafe (feat. Ben)', 203), hit('noLength', 'Café', null)]).map(m => m.videoId);
    assert.deepEqual(ids, ['right']);
    // Other alphabets, and titles that are all brackets
    assert.equal(matches({ title: 'Θάλασσα', seconds: 200 }, [hit('a', 'ΘΑΛΑΣΣΑ'), hit('b', 'Άλλο')]).length, 1);
    assert.equal(matches({ title: '(One)', seconds: 200 }, [hit('a', '(Two)'), hit('b', '(One)')])[0].videoId, 'b');
});

test('the same recording under another name: performer, length and most words agree', () => {
    const song = { title: 'Suite No. 3 in D Major: II. Air', artist: 'Bach, David Bell', seconds: 365 };
    const by = (videoId, name, artist, duration) => ({ ...hit(videoId, name, duration), artist: { name: artist } });
    const ids = matches(song, [
        by('otherPlayer', 'Bach: Suite No. 3 in D Major: II. Air', 'Someone', 365),
        by('otherTake', 'Bach: Suite No. 3 in D Major: II. Air', 'David Bell', 361),
        by('otherPiece', 'Partita in A Minor', 'David Bell', 365),
        by('right', 'Bach: Orchestral Suite No. 3 in D Major: II. Air', 'David Bell', 364),
    ]).map(m => m.videoId);
    assert.deepEqual(ids, ['right']);
});

const roomWith = async (id) => {
    await rs.createRoom(id, 'dj', id, 'any');
    await rs.joinRoom(id, 'dj', 'dj');
    await rs.joinRoom(id, 'guest', 'guest');
};

test('a playlist is queued in order; what is missing or blocked is left out, and only the sender hears it', async () => {
    await roomWith('spotify-1');
    page = embed([track('One'), track('Two'), track('Three (feat. Ben)', 'Ann, Ben'), track('Four')]);
    results = {
        'Ann One': [hit('blocked0001', 'One'), hit('one00000001', 'One')],
        'Ann Two': new Error('search timeout'),
        'Ann Three': [hit('three000001', 'Three')],
        'Ann Four': [hit('four0000001', 'Something else')],
    };
    blocked.add('blocked0001');
    const io = fakeIo();
    const socket = fakeSocket('guest', io.emitted);
    await rc.handleAddPlaylistToQueue(io, socket, { roomId: 'spotify-1', playlistId: URI });
    assert.deepEqual(io.lastRoomState().queue.map(i => [i.videoId, i.title]), [['one00000001', 'Ann - One'], ['three000001', 'Ann, Ben - Three (feat. Ben)']]);
    const mine = io.emitted.filter(e => e.target === 'self' && e.event === 'message').map(e => e.data.text);
    assert.deepEqual(mine, ['Looking up 4 songs on YouTube…', '2 of 4 songs were not found on YouTube and were left out.']);
    assert.ok(io.emitted.some(e => e.target === 'spotify-1' && e.data?.text === 'guest queued 2 tracks from a playlist'));
});

test('a private, empty or unreadable playlist changes nothing and says so', async () => {
    await roomWith('spotify-2');
    for (const [answer, message] of [
        ['<html></html>', /private or empty/], [embed([]), /private or empty/], ['<script id="__NEXT_DATA__">{oops</script>', /private or empty/],
        [new Error('network'), /private or empty/], [embed([track('Nowhere')]), /None of those/],
    ]) {
        page = answer;
        const io = fakeIo();
        await rc.handleAddPlaylistToQueue(io, fakeSocket('dj', io.emitted), { roomId: 'spotify-2', playlistId: URI });
        assert.match(io.emitted.find(e => e.event === 'error_message').data.message, message);
    }
    assert.equal((await rs.getRoom('spotify-2')).queue.length, 0);
});

test('one playlist at a time for each person', async () => {
    await roomWith('spotify-3');
    page = embed([track('One')]);
    results = { 'Ann One': [hit('one00000001', 'One')] };
    const io = fakeIo();
    const add = () => rc.handleAddPlaylistToQueue(io, fakeSocket('guest', io.emitted), { roomId: 'spotify-3', playlistId: URI });
    await Promise.all([add(), add()]);
    assert.equal((await rs.getRoom('spotify-3')).queue.length, 1);
    assert.equal(io.emitted.filter(e => e.event === 'error_message').length, 1);
    await add();
    assert.equal((await rs.getRoom('spotify-3')).queue.length, 2);
});
