const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { root, fakeIo, fakeSocket, videoId } = require('./helpers');

const rs = require(path.join(root, 'services/roomService'));
const ctl = require(path.join(root, 'controllers/roomController'));

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

test('the room list carries summaries, not queues or analysis', async () => {
    const io = fakeIo();
    const dj = fakeSocket('list-dj');
    await rs.createRoom('list-room', 'list-dj', 'Big room', 'default');
    const playing = videoId();
    await ctl.handlePlayVideo(io, dj, { roomId: 'list-room', videoId: playing });
    for (let i = 0; i < 5; i++) await rs.addToQueue('list-room', videoId());

    const room = (await rs.getAllRooms()).find(r => r.roomId === 'list-room');
    assert.equal(room.name, 'Big room');
    assert.equal(room.nowPlaying, `Song ${playing}`);
    assert.ok(Array.isArray(room.users));
    assert.equal(room.queue, undefined);
    assert.equal(room.usernames, undefined);
    assert.equal(room.currentVideo, undefined);
});

test('bursts of joins / leaves send one room list refresh', async () => {
    const io = fakeIo();
    await rs.createRoom('burst-room', 'a', 'Burst', 'default');
    for (const user of ['a', 'b', 'c', 'd']) {
        await ctl.handleJoinRoom(io, { ...fakeSocket(user), join: () => {} }, { roomId: 'burst-room' });
    }
    await sleep(400);
    assert.equal(io.emitted.filter(e => e.event === 'room_list_update').length, 1);
});
