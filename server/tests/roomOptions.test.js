const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { root, fakeIo, fakeSocket, videoId, storedRooms } = require('./helpers');

process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'mr-uploads-'));

const rs = require(path.join(root, 'services/roomService'));
const settingsLib = require(path.join(root, 'services/roomSettings'));
const rotation = require(path.join(root, 'services/rotation'));
const uploads = require(path.join(root, 'services/uploadService'));
const chat = require(path.join(root, 'services/chatService'));
const ctl = require(path.join(root, 'controllers/roomController'));

const { DEFAULT_SETTINGS, sanitizeSettings } = settingsLib;

// --- Settings ---

test('default settings reproduce the original room', () => {
    assert.deepEqual(sanitizeSettings(undefined), {
        visibility: 'public',
        theme: { style: 'classic', palette: 'default', backgroundUrl: null, decor: {} },
        content: 'all',
        genre: 'any',
        hideVideo: false,
        personalLists: false,
        djCount: 1,
        seatMode: 'request'
    });
});

test('sanitizeSettings keeps valid fields, drops bad ones, ties DJ count to personal lists', () => {
    const s = sanitizeSettings({
        visibility: 'private', content: 'music', genre: 'rock', personalLists: true, djCount: 3, seatMode: 'both',
        theme: { style: 'den', palette: 'ocean', backgroundUrl: '/api/uploads/0123456789abcdef0123456789abcdef.png' }
    });
    assert.equal(s.visibility, 'private');
    assert.equal(s.djCount, 3);
    assert.equal(s.theme.backgroundUrl, '/api/uploads/0123456789abcdef0123456789abcdef.png');

    const bad = sanitizeSettings({ visibility: 'secret', content: 'podcasts', genre: 'polka', djCount: 99, seatMode: 'fight', theme: { style: 'brutalist', palette: 'x', backgroundUrl: 'javascript:alert(1)' } });
    assert.deepEqual(bad, { ...DEFAULT_SETTINGS, theme: { style: 'classic', palette: 'default', backgroundUrl: null, decor: {} } });

    // More than one DJ only with personal lists; a films room has no lists
    assert.equal(sanitizeSettings({ djCount: 4 }).djCount, 1);
    assert.equal(sanitizeSettings({ personalLists: true, djCount: 40 }).djCount, settingsLib.MAX_DJS);
    assert.equal(sanitizeSettings({ personalLists: true, content: 'movies' }).personalLists, false);

    // A partial update leaves the rest alone
    const updated = sanitizeSettings({ genre: 'jazz' }, s);
    assert.equal(updated.genre, 'jazz');
    assert.equal(updated.theme.palette, 'ocean');
    assert.equal(updated.theme.style, 'den');
    // An older client saves the look without a style
    assert.equal(sanitizeSettings({ theme: { palette: 'gold' } }, s).theme.style, 'den');
    assert.equal(updated.personalLists, true);
    assert.equal(sanitizeSettings({ theme: { style: 'christmas' } }).theme.style, 'christmas');
});

test('decorations: known ones once, by style; none is allowed, and other changes keep them', () => {
    const s = sanitizeSettings({ theme: { style: 'reef', decor: { reef: ['whale', 'coral', 'whale', 'dragon', 7], moon: ['x'], orbit: 'ufo' } } });
    assert.deepEqual(s.theme.decor, { reef: ['coral', 'whale'] });
    assert.deepEqual(sanitizeSettings({ theme: { palette: 'gold' } }, s).theme.decor, { reef: ['coral', 'whale'] });
    assert.deepEqual(sanitizeSettings({ theme: { decor: 'cat' } }, s).theme.decor, { reef: ['coral', 'whale'] });
    assert.deepEqual(sanitizeSettings({ theme: { decor: { den: [] } } }, s).theme.decor, { den: [], reef: ['coral', 'whale'] });
    // Rooms and clients from before the other styles have the den's as a plain list
    const old = sanitizeSettings({}, { theme: { style: 'den', decor: ['cat', 'mug'] } });
    assert.deepEqual(old.theme.decor, { den: ['mug', 'cat'] });
    assert.deepEqual(sanitizeSettings({ theme: { decor: ['kitten'] } }, old).theme.decor, { den: ['kitten'] });
});

test('decorating reaches the room without a chat notice; other option changes have one', async () => {
    await rs.createRoom('decor-room', 'owner', 'Decor', 'default', { theme: { style: 'den' } });
    const update = async (userId, change) => {
        const io = fakeIo();
        await ctl.handleUpdateRoomSettings(io, fakeSocket(userId), { roomId: 'decor-room', ...change });
        return io.emitted.map(e => e.event);
    };
    const tapped = await update('owner', { settings: { theme: { decor: { den: ['kitten'] } } } });
    assert.ok(tapped.includes('room_state'));
    assert.ok(!tapped.includes('message'));
    assert.deepEqual((await rs.getRoom('decor-room')).settings.theme.decor.den, ['kitten']);
    assert.ok((await update('owner', { settings: { genre: 'jazz' } })).includes('message'));
    await update('guest', { settings: { theme: { decor: { den: [] } } } });
    assert.deepEqual((await rs.getRoom('decor-room')).settings.theme.decor.den, ['kitten'], 'only the owner');
});

test('things to do in a world: for people in the room, in its style, and only what changes something', async () => {
    await rs.createRoom('play-room', 'owner', 'Play', 'default', { theme: { style: 'garden' } });
    const act = async (fields, socket = joiningSocket('ann', ['play-room'])) => {
        const io = fakeIo();
        await ctl.handleRoomPlay(io, socket, { roomId: 'play-room', ...fields });
        return io.emitted.map(e => e.event);
    };
    assert.deepEqual(await act({ act: 'plant', plot: 1, seed: 'tulip' }, joiningSocket('eve')), [], 'not in the room');
    assert.deepEqual(await act({ act: 'feed', x: 0.5 }), [], 'another style');
    const planted = await act({ act: 'plant', plot: 1, seed: 'tulip' });
    assert.ok(planted.includes('room_state') && planted.includes('room_play'));
    assert.deepEqual(await act({ act: 'plant', plot: 1, seed: 'tulip' }), [], 'taken');
    assert.equal((await rs.getRoom('play-room')).garden.plots[1].seed, 'tulip');

    await rs.updateSettings('play-room', 'owner', { settings: { theme: { style: 'stage' } } });
    const ann = joiningSocket('ann', ['play-room']);
    assert.deepEqual(await act({ act: 'confetti' }, ann), ['room_play']);
    assert.deepEqual(await act({ act: 'confetti' }, ann), [], 'too fast');
    await rs.updateSettings('play-room', 'owner', { settings: { theme: { style: 'orbit' } } });
    assert.deepEqual(await act({ act: 'launch' }), ['room_play']);
    assert.deepEqual(await act({ act: 'launch' }), [], 'one rocket at a time');
    await rs.updateSettings('play-room', 'owner', { settings: { theme: { style: 'lodge' } } });
    assert.deepEqual(await act({ act: 'candle', candle: 3, spark: 50 }), ['room_play']);
    assert.deepEqual(await act({ act: 'owl' }), ['room_play']);
    assert.deepEqual(await act({ act: 'owl' }), [], 'one owl at a time');
    assert.ok((await rs.getRoom('play-room')).garden.plots[1], 'the garden stays for when the style comes back');
});

test('only a music room can hide the video', () => {
    const music = sanitizeSettings({ content: 'music', hideVideo: true });
    assert.equal(music.hideVideo, true);
    assert.equal(sanitizeSettings({ genre: 'jazz' }, music).hideVideo, true);
    assert.equal(sanitizeSettings({ content: 'youtube' }, music).hideVideo, false);
    for (const content of ['all', 'youtube', 'movies']) {
        assert.equal(sanitizeSettings({ content, hideVideo: true }).hideVideo, false);
    }
    assert.equal(sanitizeSettings({ content: 'music', hideVideo: 'yes' }).hideVideo, false);
});

test('invite codes: unambiguous characters, typed in any form', () => {
    for (let i = 0; i < 50; i++) assert.match(settingsLib.newInviteCode(), /^[A-HJKMNP-Z2-9]{6}$/);
    assert.equal(settingsLib.normalizeInviteCode(' ab-c 23d '), 'ABC23D');
    assert.equal(settingsLib.normalizeInviteCode('ABC10O'), null);
    assert.equal(settingsLib.normalizeInviteCode(42), null);
});

// --- Private rooms ---

test('private rooms are unlisted and need the invite code', async () => {
    await rs.createRoom('secret-room', 'owner', 'Secret', 'default', { visibility: 'private' });
    await rs.createRoom('open-room', 'owner', 'Open', 'default', {});
    const listed = (await rs.getAllRooms()).map(r => r.roomId);
    assert.ok(listed.includes('open-room'));
    assert.ok(!listed.includes('secret-room'));

    const room = await rs.getRoom('secret-room');
    assert.match(room.inviteCode, /^[A-Z2-9]{6}$/);
    assert.equal(storedRooms.get('secret-room').isPrivate, true);

    assert.equal((await rs.joinRoom('secret-room', 'stranger', 'Stranger')).denied, true);
    assert.equal((await rs.joinRoom('secret-room', 'stranger', 'Stranger', 'WRONG2')).denied, true);
    const joined = await rs.joinRoom('secret-room', 'friend', 'Friend', room.inviteCode.toLowerCase());
    assert.ok(joined.users.includes('friend'));
    assert.ok(!(await rs.joinRoom('secret-room', 'owner', 'Owner')).denied, 'owner needs no code');

    // Once in, a later visit needs no code; a new code revokes that
    await rs.syncRoomState('secret-room', [{ userId: 'owner', username: 'Owner' }]);
    assert.ok(!(await rs.joinRoom('secret-room', 'friend', 'Friend')).denied);
    await rs.syncRoomState('secret-room', [{ userId: 'owner', username: 'Owner' }]);
    assert.ok((await rs.regenerateInviteCode('secret-room', 'friend')).error, 'only the owner');
    const { room: renewed } = await rs.regenerateInviteCode('secret-room', 'owner');
    assert.notEqual(renewed.inviteCode, room.inviteCode);
    assert.equal((await rs.joinRoom('secret-room', 'friend', 'Friend')).denied, true);

    assert.deepEqual(await rs.findRoomByCode(renewed.inviteCode), { roomId: 'secret-room', name: 'Secret', code: renewed.inviteCode });
    assert.equal(await rs.findRoomByCode(room.inviteCode), null);
});

/** A socket that records the Socket.IO rooms it joins. */
const joiningSocket = (userId, inside = []) => {
    const rooms = new Set(inside);
    return { ...fakeSocket(userId), rooms, join: (id) => rooms.add(id), leave: (id) => rooms.delete(id) };
};

test('register_room on a taken id does not let a stranger into the room', async () => {
    await rs.createRoom('taken-room', 'owner', 'Taken', 'default', { visibility: 'private' });
    const stranger = joiningSocket('stranger');
    await ctl.handleCreateRoom(fakeIo(), stranger, { roomId: 'taken-room', name: 'Mine now' });
    assert.equal(stranger.rooms.size, 0);
    assert.equal((await rs.getRoom('taken-room')).ownerId, 'owner');
});

test("another user's personal channel can't be joined as a room", async () => {
    const eve = joiningSocket('eve');
    await ctl.handleJoinRoom(fakeIo(), eve, { roomId: ctl.personalRoom('victim') });
    assert.equal(eve.rooms.size, 0);
});

test('leaving a room you never entered is not announced', async () => {
    await rs.createRoom('door-room', 'owner', 'Door', 'default', { visibility: 'private' });
    const io = fakeIo();
    await ctl.handleLeaveRoom(io, joiningSocket('stranger'), { roomId: 'door-room' });
    assert.deepEqual(io.emitted, []);
});

test('leaving while the join is still being handled leaves no ghost listener', async () => {
    await rs.createRoom('quick-room', 'owner', 'Quick', 'default', {});
    const io = fakeIo();
    const socket = joiningSocket('hasty');
    const joining = ctl.handleJoinRoom(io, socket, { roomId: 'quick-room' });
    await ctl.handleLeaveRoom(io, socket, { roomId: 'quick-room' });
    await joining;
    assert.equal(socket.rooms.size, 0);
    assert.ok(!(await rs.getRoom('quick-room')).users.includes('hasty'));
});

test('the broadcast room state carries no personal lists or admission list', async () => {
    await rs.createRoom('strip-room', 'owner', 'S', 'default', { visibility: 'private', personalLists: true });
    await rs.listAdd('strip-room', 'owner', videoId());
    const pub = rs.publicRoomState(await rs.getRoom('strip-room'));
    assert.equal(pub.lists, undefined);
    assert.equal(pub.allowed, undefined);
    assert.ok(pub.inviteCode);
});

test('owner-only settings updates; switching to private creates a code', async () => {
    await rs.createRoom('opts-room', 'owner', 'Opts', 'default', {});
    assert.ok((await rs.updateSettings('opts-room', 'guest', { settings: { genre: 'pop' } })).error);

    const { room } = await rs.updateSettings('opts-room', 'owner', { name: 'Renamed', settings: { visibility: 'private', genre: 'pop' } });
    assert.equal(room.name, 'Renamed');
    assert.equal(room.settings.genre, 'pop');
    assert.ok(room.inviteCode);
    assert.equal(storedRooms.get('opts-room').inviteCode, room.inviteCode);
});

// --- Content type ---

test('content type decides songs, Cinema and DJ mix', () => {
    const { allowsTracks, allowsCinema, allowsMix } = settingsLib;
    const table = ['all', 'music', 'youtube', 'movies'].map(content => {
        const s = sanitizeSettings({ content });
        return [content, allowsTracks(s), allowsCinema(s), allowsMix(s)];
    });
    assert.deepEqual(table, [
        ['all', true, true, true],
        ['music', true, false, true],
        ['youtube', true, false, false],
        ['movies', false, true, false],
    ]);
});

test('a films-only room refuses songs', async () => {
    const emitted = [];
    const dj = fakeSocket('dj', emitted);
    await rs.createRoom('films-room', 'dj', 'Films', 'default', { content: 'movies' });
    await ctl.handleAddToQueue(fakeIo(), dj, { roomId: 'films-room', videoId: videoId() });
    await ctl.handlePlayVideo(fakeIo(), dj, { roomId: 'films-room', videoId: videoId() });
    const room = await rs.getRoom('films-room');
    assert.equal(room.queue.length, 0);
    assert.equal(room.currentVideo, null);
    assert.equal(emitted.filter(e => e.event === 'error_message').length, 2);
});

test('YouTube-video rooms have no DJ mix', async () => {
    const io = fakeIo();
    const dj = fakeSocket('ytdj');
    await rs.createRoom('yt-room', 'ytdj', 'YT', 'default', { content: 'youtube' });
    await ctl.handleUpdateMixSettings(io, dj, { roomId: 'yt-room', settings: { mode: 'automix' } });
    assert.equal((await rs.getRoom('yt-room')).mixSettings.mode, 'off');
});

// --- Personal lists and rotation ---

const listsRoom = async (roomId, djCount, seatMode = 'request') => {
    await rs.createRoom(roomId, 'a', 'Lists', 'default', { personalLists: true, djCount, seatMode });
    await rs.syncRoomState(roomId, ['a', 'b', 'c'].map(userId => ({ userId, username: userId.toUpperCase() })));
};

test('DJs take turns, each playing their own list; an empty list is skipped', async () => {
    await listsRoom('rot-room', 2);
    assert.deepEqual((await rs.takeSeat('rot-room', 'b')).room.djSeats, ['a', 'b']);
    assert.equal((await rs.takeSeat('rot-room', 'c')).granted, false, 'only 2 seats');

    const [a1, a2, b1] = [videoId(), videoId(), videoId()];
    await rs.listAdd('rot-room', 'a', a1);
    await rs.listAdd('rot-room', 'a', a2);
    let room = (await rs.listAdd('rot-room', 'b', b1)).room;
    assert.deepEqual(room.queue.map(i => [i.videoId, i.djId]), [[a1, 'a']], 'A is on deck');

    room = await rs.playNext('rot-room');
    assert.equal(room.currentVideo.videoId, a1);
    assert.equal(room.djId, 'a');
    assert.deepEqual([...room.listChanged], ['a']);
    assert.deepEqual(room.queue.map(i => [i.videoId, i.djId]), [[b1, 'b']]);

    room = await rs.playNext('rot-room');
    assert.equal(room.currentVideo.videoId, b1);
    assert.equal(room.djId, 'b', 'the controls follow the song');
    assert.deepEqual(room.queue.map(i => [i.videoId, i.djId]), [[a2, 'a']]);

    room = await rs.playNext('rot-room');
    assert.equal(room.currentVideo.videoId, a2);
    assert.deepEqual(room.queue, [], "B's list is empty: no one on deck");

    room = await rs.playNext('rot-room');
    assert.equal(room.currentVideo, null);
    assert.ok(room.djSeats.includes(room.djId));
});

/** A personal-lists room of `a` and `b`, with a song playing. */
const seatedRoom = ({ djCount, djSeats, djId = 'a', seatMode = 'request' }) => ({
    settings: { personalLists: true, djCount, seatMode },
    users: ['a', 'b'], hostId: 'a', djId, djSeats, turnDj: djId, lists: {}, queue: [],
    currentVideo: { uid: 'song', videoId: 'x' }
});

test('one DJ: handing the seat over mid-song hands over the controls too', () => {
    const room = seatedRoom({ djCount: 1, djSeats: ['a'] });
    assert.equal(rotation.handOverSeat(room, 'a', 'b'), true);
    assert.deepEqual(room.djSeats, ['b']);
    assert.equal(room.djId, 'b');
});

test('lowering the DJ count or leaving a seat never leaves a DJ without a seat in control', () => {
    const lowered = seatedRoom({ djCount: 1, djSeats: ['a', 'b'], djId: 'b' });
    rotation.syncSeats(lowered);
    assert.deepEqual(lowered.djSeats, ['a']);
    assert.equal(lowered.djId, 'a');

    const left = seatedRoom({ djCount: 2, djSeats: ['a', 'b'], djId: 'b' });
    rotation.leaveSeat(left, 'b');
    assert.equal(left.djId, 'a');
});

test('one DJ: a stolen seat changes the controls with the next song, even one the old DJ picks', () => {
    const room = seatedRoom({ djCount: 1, djSeats: ['a'], seatMode: 'steal' });
    rotation.placeStealBid(room, 'b');
    rotation.resolveSteal(room, 'song', () => 0);
    rotation.syncSeats(room); // someone joins meanwhile
    assert.deepEqual(room.djSeats, ['b']);
    assert.equal(room.djId, 'a');
    rotation.onTrackStart(room);
    assert.equal(room.djId, 'b');
});

test('a DJ whose seat was stolen loses the controls once a film replaces the song', () => {
    const room = seatedRoom({ djCount: 1, djSeats: ['a'], seatMode: 'steal' });
    rotation.placeStealBid(room, 'b');
    rotation.resolveSteal(room, 'song', () => 0);
    room.currentVideo = { uid: 'film', kind: 'cinema' };
    rotation.syncSeats(room);
    assert.equal(room.djId, 'b');
});

test('list edits: reorder, remove and the song on deck follows', async () => {
    await listsRoom('edit-room', 1);
    const ids = [videoId(), videoId(), videoId()];
    for (const id of ids) await rs.listAdd('edit-room', 'a', id);
    let list = await rs.getMyList('edit-room', 'a');
    let room = await rs.listMove('edit-room', 'a', list[2].uid, 0);
    assert.equal(room.queue[0].videoId, ids[2]);
    room = await rs.listRemove('edit-room', 'a', list[2].uid);
    assert.equal(room.queue[0].videoId, ids[0]);
    assert.equal(await rs.removeFromQueue('edit-room', 0), null, 'the on-deck song is not the shared queue');
    room = await rs.listClear('edit-room', 'a');
    assert.deepEqual(room.queue, []);
    assert.equal(await rs.listAdd('edit-room', 'stranger', videoId()).then(r => r && r.room), null);
});

test('switching personal lists off empties the rotation from the queue', async () => {
    await listsRoom('off-room', 1);
    await rs.listAdd('off-room', 'a', videoId());
    await rs.listAdd('off-room', 'a', videoId());
    await rs.playNext('off-room');
    assert.equal((await rs.getRoom('off-room')).queue.length, 1);
    const { room } = await rs.updateSettings('off-room', 'a', { settings: { personalLists: false } });
    assert.deepEqual(room.queue, []);
    assert.deepEqual(room.djSeats, []);
});

test('a room without personal lists has no list operations', async () => {
    await rs.createRoom('nolists-room', 'a', 'N', 'default', {});
    assert.equal(await rs.listAdd('nolists-room', 'a', videoId()), null);
});

// --- Stealing ---

test('drawWinner favours the fastest bid but lets anyone win', () => {
    const bids = [{ userId: 'slow', at: 30 }, { userId: 'fast', at: 10 }, { userId: 'mid', at: 20 }];
    assert.equal(rotation.drawWinner(bids, () => 0), 'fast');
    assert.equal(rotation.drawWinner(bids, () => 0.99), 'slow');
    // weights 1, 1/2, 1/3 of 11/6: 'mid' wins between 6/11 and 9/11
    assert.equal(rotation.drawWinner(bids, () => 0.7), 'mid');
    assert.equal(rotation.drawWinner([]), null);
});

test('a steal takes the seat whose turn is next; the loser waits before stealing back', async () => {
    await listsRoom('steal-room', 2, 'steal');
    await rs.takeSeat('steal-room', 'b');
    for (const dj of ['a', 'b']) await rs.listAdd('steal-room', dj, videoId());
    await rs.listAdd('steal-room', 'c', videoId());
    let room = await rs.playNext('steal-room'); // A plays, B on deck

    assert.equal((await rs.stealBid('steal-room', 'a')).ok, false, 'DJs cannot steal');
    const bid = await rs.stealBid('steal-room', 'c');
    assert.deepEqual([bid.ok, bid.first], [true, true]);
    assert.equal((await rs.stealBid('steal-room', 'c')).ok, false, 'one bid each');

    const outcome = await rs.resolveSteal('steal-room', room.currentVideo.uid);
    assert.deepEqual([outcome.winner, outcome.victim], ['c', 'b']);
    room = outcome.room;
    assert.deepEqual(room.djSeats, ['a', 'c']);
    assert.equal(room.queue[0].djId, 'c', "the thief's song is on deck");
    assert.equal(room.djId, 'a', 'A keeps the controls until their song ends');
    assert.equal(await rs.resolveSteal('steal-room', room.currentVideo.uid), null, 'one round per song');

    room = await rs.playNext('steal-room');
    assert.equal(room.djId, 'c');
    assert.match((await rs.stealBid('steal-room', 'b')).reason, /wait/);
});

test('shared-queue room: the steal winner takes over when the next song starts', async () => {
    await rs.createRoom('steal-shared', 'a', 'S', 'default', { seatMode: 'both' });
    await rs.syncRoomState('steal-shared', [{ userId: 'a', username: 'A' }, { userId: 'b', username: 'B' }]);
    await rs.addToQueue('steal-shared', videoId());
    await rs.addToQueue('steal-shared', videoId());
    let room = await rs.playNext('steal-shared');
    assert.equal((await rs.stealBid('steal-shared', 'b')).ok, true);
    room = (await rs.resolveSteal('steal-shared', room.currentVideo.uid)).room;
    assert.equal(room.djId, 'a');
    room = await rs.playNext('steal-shared');
    assert.equal(room.djId, 'b');
});

test('request-only rooms have no stealing', async () => {
    await rs.createRoom('nosteal', 'a', 'N', 'default', {});
    await rs.syncRoomState('nosteal', [{ userId: 'a', username: 'A' }, { userId: 'b', username: 'B' }]);
    await rs.playVideo('nosteal', videoId());
    assert.equal((await rs.stealBid('nosteal', 'b')).ok, false);
});

// --- Uploads and chat images ---

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);

test('uploads accept images by their bytes, not their name', async () => {
    assert.equal(uploads.sniffImage(PNG), 'png');
    assert.equal(uploads.sniffImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
    assert.equal(uploads.sniffImage(Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBP'), Buffer.alloc(8)])), 'webp');

    const url = await uploads.saveImage(PNG);
    assert.match(url, /^\/api\/uploads\/[a-f0-9]{32}\.png$/);
    assert.ok(fs.existsSync(path.join(process.env.UPLOAD_DIR, url.split('/').pop())));
    await assert.rejects(uploads.saveImage(Buffer.from('<html>hello</html>')), { status: 415 });
    await assert.rejects(uploads.saveImage(Buffer.alloc(uploads.MAX_UPLOAD_BYTES + 1, 0xff)), { status: 413 });
});

test('chat images must come from this server', () => {
    const url = '/api/uploads/0123456789abcdef0123456789abcdef.jpg';
    assert.deepEqual(chat.sanitizeImage({ url, width: 800, height: 600 }), { url, width: 800, height: 600 });
    assert.equal(chat.sanitizeImage({ url: 'https://evil.example/x.jpg', width: 1, height: 1 }), null);
    assert.equal(chat.sanitizeImage({ url, width: 0, height: 600 }), null);
});
