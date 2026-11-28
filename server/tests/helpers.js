// Test helpers: in-memory Redis, stubbed PostgreSQL repositories and YouTube
// oEmbed, so room / mix logic can be exercised without any services running.
const path = require('path');

process.env.NODE_ENV = 'test'; // redisClient → ioredis-mock

const root = path.join(__dirname, '..');

const stubModule = (rel, exports) => {
    const file = require.resolve(path.join(root, rel));
    require.cache[file] = { id: file, filename: file, loaded: true, exports };
};

stubModule('repositories/roomRepository', {
    findRoomById: async () => null,
    findAllRooms: async () => [],
    findRoomsByOwner: async () => [],
    createRoom: async (room) => room,
    addRoomMember: async () => {},
    deleteRoom: async () => {}
});
stubModule('repositories/historyRepository', { recordWatchHistory: async () => {} });

// oEmbed lookups: every video is embeddable and titled "Song <id>"
const realFetch = global.fetch;
global.fetch = async (url, opts) => {
    const m = String(url).match(/oembed\?url=.*v=([\w-]{11})/);
    if (m) return { ok: true, status: 200, json: async () => ({ title: `Song ${m[1]}` }) };
    return realFetch(url, opts);
};

/** A fake Socket.IO server that records everything emitted. */
const fakeIo = () => {
    const emitted = [];
    const io = {
        emitted,
        to: (target) => ({ emit: (event, data) => emitted.push({ target, event, data }) }),
        in: () => ({ fetchSockets: async () => [] }),
        emit: (event, data) => emitted.push({ target: '*', event, data }),
        lastRoomState: () => [...emitted].reverse().find(e => e.event === 'room_state')?.data
    };
    return io;
};

const fakeSocket = (userId, emitted = []) => ({
    userId,
    user: { username: userId },
    emit: (event, data) => emitted.push({ target: 'self', event, data })
});

let counter = 0;
/** 11-character YouTube-style id, unique per call. */
const videoId = () => `vid${String(++counter).padStart(8, '0')}`;

module.exports = { root, fakeIo, fakeSocket, videoId };
