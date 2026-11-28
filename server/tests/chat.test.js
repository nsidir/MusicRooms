const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { root, fakeIo, fakeSocket } = require('./helpers');

const rs = require(path.join(root, 'services/roomService'));
const ctl = require(path.join(root, 'controllers/roomController'));
const chat = require(path.join(root, 'services/chatService'));
const gifs = require(path.join(root, 'services/gifService'));

let n = 0;
const setup = async () => {
    const roomId = `chat-room-${++n}`;
    await rs.createRoom(roomId, 'dj', 'Room', 'default');
    return { roomId, io: fakeIo(), alice: fakeSocket('alice'), bob: fakeSocket('bob') };
};
const lastMessage = (io) => [...io.emitted].reverse().find(e => e.event === 'message')?.data;

const GIF = {
    slug: 'hello-hi-662', title: 'Hello',
    url: 'https://static.klipy.com/ii/935d7ab9d8c6202580a668421940ec81',
    preview: 'https://static.klipy.com/ii/aaaa', width: 498, height: 280
};

test('messages get an id, are stored, and replayed to joiners with reactions', async () => {
    const { roomId, io, alice, bob } = await setup();
    await ctl.handleSendMessage(io, alice, { roomId, text: '  hi there  ' });
    const msg = lastMessage(io);
    assert.ok(msg.id);
    assert.equal(msg.text, 'hi there');
    assert.equal(msg.senderId, 'alice');
    assert.deepEqual(msg.reactions, {});

    await ctl.handleReact(io, bob, { roomId, messageId: msg.id, emoji: '🔥' });
    const joinerEvents = [];
    const carol = { ...fakeSocket('carol', joinerEvents), join: () => {} };
    await ctl.handleJoinRoom(io, carol, { roomId });
    const history = joinerEvents.find(e => e.event === 'chat_history').data;
    assert.equal(history.messages.length, 1);
    assert.deepEqual(history.messages[0].reactions, { '🔥': ['bob'] });
});

test('empty messages are dropped; text is capped', async () => {
    const { roomId, io, alice } = await setup();
    await ctl.handleSendMessage(io, alice, { roomId, text: '   ' });
    await ctl.handleSendMessage(io, alice, { roomId });
    assert.equal(lastMessage(io), undefined);
    await ctl.handleSendMessage(io, alice, { roomId, text: 'x'.repeat(900) });
    assert.equal(lastMessage(io).text.length, 500);
});

test('reactions toggle per user and broadcast the new totals', async () => {
    const { roomId, io, alice, bob } = await setup();
    await ctl.handleSendMessage(io, alice, { roomId, text: 'track!' });
    const { id } = lastMessage(io);
    const reactionsOf = () => [...io.emitted].reverse().find(e => e.event === 'message_reactions').data;

    await ctl.handleReact(io, alice, { roomId, messageId: id, emoji: '😂' });
    await ctl.handleReact(io, bob, { roomId, messageId: id, emoji: '😂' });
    await ctl.handleReact(io, bob, { roomId, messageId: id, emoji: '👍🏽' });
    assert.deepEqual(reactionsOf(), { messageId: id, reactions: { '😂': ['alice', 'bob'], '👍🏽': ['bob'] } });

    await ctl.handleReact(io, alice, { roomId, messageId: id, emoji: '😂' });
    await ctl.handleReact(io, bob, { roomId, messageId: id, emoji: '👍🏽' });
    assert.deepEqual(reactionsOf().reactions, { '😂': ['bob'] });
});

test('reactions must be a single emoji on a known message, by a room member', async () => {
    const { roomId, io, alice } = await setup();
    await ctl.handleSendMessage(io, alice, { roomId, text: 'hey' });
    const { id } = lastMessage(io);
    const before = io.emitted.length;
    for (const emoji of ['a', 'hello', '<img>', '', '😂😂', 42, null]) {
        await ctl.handleReact(io, alice, { roomId, messageId: id, emoji });
    }
    await ctl.handleReact(io, alice, { roomId, messageId: 'nope', emoji: '😂' });
    const outsider = { ...fakeSocket('mallory'), rooms: new Set(['other-room']) };
    await ctl.handleReact(io, outsider, { roomId, messageId: id, emoji: '😂' });
    await ctl.handleSendMessage(io, outsider, { roomId, text: 'spam' });
    assert.equal(io.emitted.length, before);

    for (const ok of ['❤️', '👨‍👩‍👧', '🇬🇷', '1️⃣', '🎧', '👍🏻']) assert.equal(chat.sanitizeEmoji(ok), ok);
});

test('distinct reactions per message are capped', async () => {
    const { roomId, io, alice } = await setup();
    await ctl.handleSendMessage(io, alice, { roomId, text: 'react away' });
    const { id } = lastMessage(io);
    const emojis = [...'😀😁😂🤣😃😄😅😆😉😊😋😎😍😘🥰😗😙🥲😚🙂🤗🤩'];
    for (const e of emojis) await chat.toggleReaction(roomId, id, e, 'alice');
    const [stored] = await chat.getHistory(roomId);
    assert.equal(Object.keys(stored.reactions).length, 20);
});

test('GIF messages accept only KLIPY-hosted media and trigger a share', async () => {
    const { roomId, io, alice } = await setup();
    const calls = [];
    const realFetch = global.fetch;
    process.env.KLIPY_API_KEY = 'test-key';
    global.fetch = async (url, opts) => {
        calls.push({ url: String(url), opts });
        return { ok: true, status: 200, json: async () => ({ result: true }) };
    };
    try {
        await ctl.handleSendMessage(io, alice, { roomId, gif: GIF, gifQuery: 'hello' });
        const msg = lastMessage(io);
        assert.equal(msg.text, '');
        assert.deepEqual(msg.gif, GIF);
        await new Promise(r => setImmediate(r));
        assert.equal(calls.length, 1);
        assert.match(calls[0].url, /\/test-key\/gifs\/share\/hello-hi-662$/);
        assert.equal(JSON.parse(calls[0].opts.body).q, 'hello');

        const before = io.emitted.length;
        for (const bad of [
            { ...GIF, url: 'https://evil.example/x.gif' },
            { ...GIF, url: 'http://static.klipy.com/ii/x' },
            { ...GIF, slug: '../../x' },
            { ...GIF, width: 0 }
        ]) await ctl.handleSendMessage(io, alice, { roomId, gif: bad });
        assert.equal(io.emitted.length, before);
        // A foreign preview falls back to the main url
        assert.equal(chat.sanitizeGif({ ...GIF, preview: 'https://evil.example/p.gif' }).preview, GIF.url);
    } finally {
        global.fetch = realFetch;
        delete process.env.KLIPY_API_KEY;
    }
});

test('history keeps the last 100 messages', async () => {
    const { roomId, io, alice } = await setup();
    for (let i = 0; i < 105; i++) await ctl.handleSendMessage(io, alice, { roomId, text: `m${i}` });
    const history = await chat.getHistory(roomId);
    assert.equal(history.length, 100);
    assert.equal(history[0].text, 'm5');
});

test('KLIPY results are normalised to webp/gif renditions, skipping ads', async () => {
    const realFetch = global.fetch;
    process.env.KLIPY_API_KEY = 'k';
    const seen = [];
    global.fetch = async (url) => {
        seen.push(new URL(String(url)));
        return {
            ok: true, status: 200,
            json: async () => ({
                result: true,
                data: {
                    data: [
                        { type: 'ad', slug: 'ad-1' },
                        {
                            id: 1, slug: 'dance-1', title: 'Dance', type: 'gif',
                            file: {
                                md: { webp: { url: 'https://static.klipy.com/md.webp', width: 320, height: 180 }, gif: { url: 'https://static.klipy.com/md.gif', width: 320, height: 180 } },
                                sm: { gif: { url: 'https://static.klipy.com/sm.gif', width: 200, height: 112 } }
                            }
                        }
                    ],
                    current_page: 2, per_page: 24, has_next: true
                }
            })
        };
    };
    try {
        const page = await gifs.search({ q: 'dance moves', page: 2, userId: 'alice' });
        assert.deepEqual(page, {
            gifs: [{
                slug: 'dance-1', title: 'Dance',
                url: 'https://static.klipy.com/md.webp', width: 320, height: 180,
                preview: 'https://static.klipy.com/sm.gif', previewWidth: 200, previewHeight: 112
            }],
            page: 2, hasNext: true
        });
        const u = seen[0];
        assert.equal(u.pathname, '/api/v1/k/gifs/search');
        assert.equal(u.searchParams.get('q'), 'dance moves');
        assert.equal(u.searchParams.get('customer_id'), gifs.customerId('alice'));
        assert.notEqual(u.searchParams.get('customer_id'), 'alice');
        await assert.rejects(() => gifs.search({ q: '  ' }), /Missing search query/);
    } finally {
        global.fetch = realFetch;
        delete process.env.KLIPY_API_KEY;
    }
});

test('without KLIPY_API_KEY the GIF service is off', async () => {
    delete process.env.KLIPY_API_KEY;
    assert.equal(gifs.isEnabled(), false);
    await assert.rejects(() => gifs.trending({ page: 1 }), e => e.status === 503);
});

test('every emoji the client pickers offer passes the server check', () => {
    const fs = require('fs');
    const src = fs.readFileSync(path.join(root, '../client/systems/chat/emojiData.ts'), 'utf8');
    const data = JSON.parse(src.slice(src.indexOf('= [') + 2, src.lastIndexOf(']') + 1));
    const emojis = data.flatMap(c => c.emojis.map(e => e[0]));
    assert.ok(emojis.length > 1000);
    const rejected = emojis.filter(e => chat.sanitizeEmoji(e) !== e);
    assert.deepEqual(rejected, []);
});
