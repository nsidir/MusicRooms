const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const path = require('path');
const { root } = require('./helpers');

// Slow user store: auth takes a while, like a loaded PostgreSQL
const AUTH_DELAY_MS = 300;
const userService = require.resolve(path.join(root, 'services/userService'));
require.cache[userService] = {
    id: userService, filename: userService, loaded: true,
    exports: {
        getUser: async () => null,
        createGuest: async (username) => {
            await new Promise(r => setTimeout(r, AUTH_DELAY_MS));
            return { userId: `u-${username}`, username, token: 't' };
        },
        updateUserSocket: async () => {}
    }
};

const { Server } = require('socket.io');
const { setupSocket } = require(path.join(root, 'socket'));

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// socket.io-client buffers emits until the server acknowledges the namespace
// CONNECT, then flushes them at once; this speaks the wire protocol to do the same.
const connectAndJoin = (port, roomId) => new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`);
    const packets = [];
    ws.onerror = reject;
    ws.onmessage = ({ data }) => {
        packets.push(data);
        if (data.startsWith('0')) ws.send('40{"username":"Early"}'); // engine open → CONNECT
        else if (data.startsWith('40')) ws.send(`42["join_room",{"roomId":"${roomId}"}]`);
        else if (data === '2') ws.send('3'); // ping
        if (data.startsWith('40') || data.startsWith('44')) resolve({ ws, packets });
    };
});

test('join_room emitted right after connecting is handled even when auth is slow', async () => {
    const httpServer = http.createServer();
    const io = new Server(httpServer);
    setupSocket(io);
    await new Promise(r => httpServer.listen(0, '127.0.0.1', r));
    const { port } = httpServer.address();

    try {
        const { ws, packets } = await connectAndJoin(port, 'early-room');
        await sleep(AUTH_DELAY_MS + 300);

        const members = io.sockets.adapter.rooms.get('early-room');
        assert.ok(members && members.size === 1, `socket should be in the room; packets: ${packets.join(' | ')}`);
        const auth = packets.find(p => p.startsWith('42["auth_success"'));
        assert.ok(auth, 'auth_success is sent');
        assert.match(JSON.parse(auth.slice(2))[1].username, /^User-/, 'a guest cannot choose a name');
        ws.close();
    } finally {
        io.close();
        httpServer.close();
    }
});

test('a malformed event is logged, not fatal', async () => {
    const httpServer = http.createServer();
    const io = new Server(httpServer);
    setupSocket(io);
    await new Promise(r => httpServer.listen(0, '127.0.0.1', r));
    const errors = [];
    const realError = console.error;
    console.error = (...args) => errors.push(args[0]);

    try {
        const { ws } = await connectAndJoin(httpServer.address().port, 'sturdy-room');
        await sleep(AUTH_DELAY_MS + 300);
        ws.send('42["leave_room"]');
        ws.send('42["play_video",null]');
        ws.send('42["cinema_play",{"stream":{"infoHash":{}},"roomId":{}}]');
        ws.send('42["register_room",{"roomId":"sturdy-2","settings":5,"name":{}}]');
        await sleep(200);
        assert.equal(ws.readyState, WebSocket.OPEN);
        assert.ok(io.sockets.adapter.rooms.has('sturdy-2'), 'later events are still handled');
        ws.close();
    } finally {
        console.error = realError;
        io.close();
        httpServer.close();
    }
});
