// Cinema watchlist API: saving, listing and removing specific streams.
const { test } = require('node:test');
const assert = require('node:assert/strict');
require('./helpers');
const watchlist = require('../controllers/watchlistController');

const HASH = 'c'.repeat(40);

const call = async (handler, { userId = 'u1', isGuest = false, body, id } = {}) => {
    const out = { status: 200 };
    const res = {
        status: (code) => { out.status = code; return res; },
        json: (data) => { out.body = data; },
        end: () => {},
    };
    await handler({ viewer: { userId, isGuest }, body, params: { id } }, res);
    return out;
};

const episode = (n) => ({
    title: 'Show', type: 'series', imdbId: 'tt1234567', season: 1, episode: n,
    stream: { infoHash: HASH, fileIdx: null, sources: ['tracker:udp://a'], filename: 'Show.S01.mkv', quality: '1080p' },
});

test('a saved stream comes back as a request that can be played, title untouched', async () => {
    const { status, body } = await call(watchlist.add, { body: episode(1) });
    assert.equal(status, 201);
    const { items } = (await call(watchlist.list)).body;
    assert.equal(items.length, 1);
    assert.equal(items[0].id, body.item.id);
    assert.equal(items[0].title, 'Show', 'the episode tag is only added when it is played');
    assert.equal(items[0].stream.infoHash, HASH);
    assert.deepEqual(items[0].stream.sources, ['tracker:udp://a']);
});

test('the same stream is saved once; another episode of the same pack is another entry', async () => {
    const user = { userId: 'u2' };
    const first = await call(watchlist.add, { ...user, body: episode(1) });
    const again = await call(watchlist.add, { ...user, body: episode(1) });
    assert.equal(again.body.item.id, first.body.item.id);
    await call(watchlist.add, { ...user, body: episode(2) });
    assert.equal((await call(watchlist.list, user)).body.items.length, 2);
});

test('lists are personal: nobody else sees or removes an entry', async () => {
    const mine = (await call(watchlist.add, { userId: 'u3', body: episode(1) })).body.item;
    assert.deepEqual((await call(watchlist.list, { userId: 'u4' })).body.items, []);
    assert.equal((await call(watchlist.remove, { userId: 'u4', id: mine.id })).status, 404);
    assert.equal((await call(watchlist.remove, { userId: 'u3', id: mine.id })).status, 204);
    assert.deepEqual((await call(watchlist.list, { userId: 'u3' })).body.items, []);
});

test('guests and broken streams are refused', async () => {
    assert.equal((await call(watchlist.add, { isGuest: true, body: episode(1) })).status, 403);
    assert.equal((await call(watchlist.add, { body: { title: 'x', stream: { infoHash: 'nope' } } })).status, 400);
});

test('a list is full at 200 streams', async () => {
    for (let n = 1; n <= 200; n++) await call(watchlist.add, { userId: 'u5', body: episode(n) });
    assert.equal((await call(watchlist.add, { userId: 'u5', body: episode(201) })).status, 400);
});
