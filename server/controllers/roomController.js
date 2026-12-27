const crypto = require('crypto');
const {
    getRoom,
    getAllRooms,
    createRoom,
    deleteRoom,
    joinRoom,
    syncRoomState,
    playVideo,
    pauseVideo,
    resumeVideo,
    seekVideo,
    addToQueue,
    addPlaylistToQueue,
    removeFromQueue,
    moveInQueue,
    clearQueue,
    playNext,
    updateMixSettings,
    setTransitions,
    setTrackMeta,
    startTransition,
    setTempo,
    planMix,
    advanceMix,
    applyAnalysis,
    pendingAnalysis,
    playCinema,
    stopCinema,
    addCinemaToQueue,
    fetchPlaylist,
    publicRoomState,
    updateSettings,
    playInRoom,
    regenerateInviteCode,
    listAdd,
    listAddMany,
    listRemove,
    listMove,
    listClear,
    getMyList,
    takeSeat,
    handOverSeat,
    leaveSeat,
    stealBid,
    resolveSteal
} = require('../services/roomService');
const { allowsTracks, allowsCinema, allowsMix, allowsRequest } = require('../services/roomSettings');
const { KEPT, parseAct, styleOf } = require('../services/roomPlay');
const { STEAL_WINDOW_MS } = require('../services/rotation');
const savedListRepository = require('../repositories/savedListRepository');
const cinemaCatalog = require('../services/cinema/catalogService');
const torrentEngine = require('../services/cinema/torrentEngine');
const { magnetFromStream } = require('../services/cinema/stremio');
const audioConverter = require('../services/cinema/audioConverter');
const { rememberMagnet, localUrl } = require('./cinemaController');
const { nextMixStep } = require('../services/mixService');
const analysisService = require('../services/analysisService');
const chatService = require('../services/chatService');
const gifService = require('../services/gifService');

// The Socket.IO room carrying one user's directed messages. Prefixed so that
// it can't be entered as a listening room (see handleJoinRoom).
const PERSONAL_PREFIX = 'user:';
const personalRoom = (userId) => `${PERSONAL_PREFIX}${userId}`;

// Reconcile the persisted room with the sockets actually connected to it.
// `excludeSocketId` lets us drop a socket that is mid-disconnect (still listed
// in io rooms during the 'disconnecting' event).
const sanitizeRoom = async (io, roomId, excludeSocketId = null) => {
    const sockets = await io.in(roomId).fetchSockets();
    const activeUsers = sockets
        .filter(s => s.id !== excludeSocketId && s.userId)
        .map(s => ({ userId: s.userId, username: s.user?.username || 'User' }));

    return await syncRoomState(roomId, activeUsers);
};

// The room list changes on every join / leave / disconnect, and each refresh
// reads Postgres + Redis and goes to every connected client. Coalesce bursts
// (a room filling up, a reconnect storm) into one refresh per window.
const ROOM_LIST_DEBOUNCE_MS = 250;
let roomListTimer = null;

const broadcastRoomList = (io) => {
    if (roomListTimer) return;
    roomListTimer = setTimeout(async () => {
        roomListTimer = null;
        try {
            io.emit('room_list_update', await getAllRooms());
        } catch (err) {
            console.error('[Controller] room list broadcast failed:', err);
        }
    }, ROOM_LIST_DEBOUNCE_MS);
};

// Every room_state broadcast says whether the server can deliver track audio
// (GET /api/audio/:videoId), i.e. whether clients may use the Web Audio engine.
// Added at emit time only; the room stored in Redis is unchanged.
// Personal lists are never in the broadcast: each owner gets theirs as
// 'my_list' whenever it changed (see rotation.markListChanged).
const emitRoomState = (io, roomId, room) => {
    armMixTimer(io, roomId, room);
    io.to(roomId).emit('room_state', room && {
        ...publicRoomState(room),
        audioAvailable: analysisService.isEnabled(),
        cinemaAvailable: cinemaCatalog.isEnabled() && allowsCinema(room.settings)
    });
    for (const userId of room?.listChanged || []) {
        io.to(personalRoom(userId)).emit('my_list', { roomId, items: (room.lists && room.lists[userId]) || [] });
    }
};

// The armed mix of each room (see mixService: mixPlan) runs on a timer here. Every
// broadcast brings it in line with the room, which also picks it up again after a
// restart, when the first client is back.
const mixTimers = new Map();

const armMixTimer = (io, roomId, room) => {
    const step = room && nextMixStep(room);
    const armed = mixTimers.get(roomId);
    if (armed && armed.id === step?.id && armed.at === step.at) return;

    clearTimeout(armed?.timer);
    mixTimers.delete(roomId);
    if (!step) return;
    const timer = setTimeout(() => {
        mixTimers.delete(roomId);
        runMixStep(io, roomId, step.id).catch(err => console.error('[Mix] step failed:', err));
    }, Math.max(0, step.at - Date.now()));
    timer.unref();
    mixTimers.set(roomId, { ...step, timer });
};

const runMixStep = async (io, roomId, planId) => {
    const result = await advanceMix(roomId, planId);
    if (!result) return;
    emitRoomState(io, roomId, result.room);
    if (result.started) announceMix(io, roomId, result.room);
};

const sendMyList = async (io, roomId, userId) =>
    io.to(personalRoom(userId)).emit('my_list', { roomId, items: await getMyList(roomId, userId) });

const trackCard = ({ videoId, title }) => ({ videoId, title });

/** `track`: the song the notice is about, for clients that show it as a card. */
const systemMessage = (io, roomId, text, track) => {
    io.to(roomId).emit('message', { id: `sys-${crypto.randomUUID()}`, system: true, text, track, timestamp: Date.now() });
};

// Kick off audio analysis (BPM, key, silence bounds, waveform) for the
// current track and the next few queued ones. Runs in the background; each
// result is attached to the room and broadcast as it lands.
const analyzeUpcoming = async (io, roomId) => {
    if (!analysisService.isEnabled()) return;
    const room = await getRoom(roomId);
    for (const videoId of pendingAnalysis(room)) {
        analysisService.analyzeVideo(videoId)
            .then(async (result) => {
                if (!result) return;
                const updated = await applyAnalysis(roomId, videoId, analysisService.summarize(result));
                if (updated) emitRoomState(io, roomId, updated);
            })
            .catch(err => console.error('[Analysis] apply failed:', err));
    }
};

// --- Registry ---

const handleCreateRoom = async (io, socket, { roomId, name, style, settings } = {}) => {
    if (typeof roomId !== 'string' || !/^[\w-]{1,64}$/.test(roomId)) return;
    const room = await createRoom(roomId, socket.userId, typeof name === 'string' ? name.trim().slice(0, 60) : '', style, settings);
    // The id was taken: entering someone else's room goes through join_room and its invite code
    if (room.ownerId !== socket.userId) return;
    console.log(`[Controller] Created room: ${roomId} (Owner: ${socket.userId})`);

    socket.join(roomId);
    await sanitizeRoom(io, roomId);
    broadcastRoomList(io);
};

const handleGetRooms = async (io, socket) => {
    const rooms = await getAllRooms();
    socket.emit('room_list_update', rooms);
};

const handleDeleteRoom = async (io, socket, { roomId }) => {
    const result = await deleteRoom(roomId, socket.userId);

    if (result && result.deleted) {
        console.log(`[Controller] Room ${roomId} deleted by ${socket.userId}`);

        io.to(roomId).emit('room_closed');
        chatService.clearHistory(roomId).catch(() => {});

        const sockets = await io.in(roomId).fetchSockets();
        sockets.forEach(s => s.leave(roomId));

        broadcastRoomList(io);
    } else {
        socket.emit('error_message', { message: 'Failed to delete room. You may not be the owner.' });
    }
};

// --- Room membership ---

const handleJoinRoom = async (io, socket, { roomId, code } = {}) => {
    if (typeof roomId !== 'string' || !roomId || roomId.startsWith(PERSONAL_PREFIX)) return;
    const username = socket.user?.username || 'User';

    // Private rooms: no code (or a wrong one) and the socket never enters
    const attempt = Symbol(roomId);
    socket.joining = { ...socket.joining, [roomId]: attempt };
    const joined = await joinRoom(roomId, socket.userId, username, code);
    if (joined?.denied) {
        socket.emit('join_denied', { roomId, reason: code ? 'bad_code' : 'code_required' });
        return;
    }
    // Left again (or gone) while joining: joinRoom listed them, so take them out
    if (socket.joining[roomId] !== attempt || socket.disconnected) {
        await sanitizeRoom(io, roomId);
        return;
    }

    socket.join(roomId);
    const room = await sanitizeRoom(io, roomId);

    console.log(`[Controller] ${username} (${socket.userId}) joined room ${roomId}`);

    // Recent chat (with reactions) for the joiner, before the "joined" notice
    socket.emit('chat_history', { roomId, messages: await chatService.getHistory(roomId) });

    systemMessage(io, roomId, `${username} joined the room`);
    emitRoomState(io, roomId, room);
    if (room?.settings?.personalLists) sendMyList(io, roomId, socket.userId);
    broadcastRoomList(io);
    analyzeUpcoming(io, roomId);
};

const removeUserFromRoom = async (io, socket, roomId, excludeSocketId) => {
    const room = await sanitizeRoom(io, roomId, excludeSocketId);
    if (!room) return;

    const username = socket.user?.username || 'A user';
    // Still here in another tab or device
    if (!room.users.includes(socket.userId)) systemMessage(io, roomId, `${username} left the room`);
    emitRoomState(io, roomId, room);
    broadcastRoomList(io);
};

const handleLeaveRoom = async (io, socket, { roomId }) => {
    if (socket.joining) delete socket.joining[roomId];
    if (!inRoom(socket, roomId)) return; // e.g. refused at the door of a private room
    socket.leave(roomId);
    await removeUserFromRoom(io, socket, roomId, socket.id);
};

const handleDisconnect = async (io, socket) => {
    for (const roomId of socket.rooms) {
        if (roomId === socket.id || roomId === personalRoom(socket.userId)) continue;
        console.log(`[Controller] ${socket.userId} disconnecting from ${roomId}`);
        await removeUserFromRoom(io, socket, roomId, socket.id);
    }
};

// --- DJ Request Flow ---

const handleRequestDj = async (io, socket, { roomId }) => {
    const room = await sanitizeRoom(io, roomId);
    if (!room) return;

    // A free seat (no DJ, or a free rotation seat) is taken right away
    const seat = await takeSeat(roomId, socket.userId);
    if (seat?.granted) {
        emitRoomState(io, roomId, seat.room);
        systemMessage(io, roomId, `${socket.user?.username || 'A user'} is now ${seat.room.settings.djCount > 1 ? 'one of the DJs' : 'the DJ'}`);
        startIfIdle(io, roomId);
        return;
    }

    if (!allowsRequest(room.settings)) {
        socket.emit('error_message', { message: 'In this room DJ seats are stolen, not requested: hit Steal while a song plays.' });
        return;
    }
    if (room.djId && room.djId !== socket.userId) {
        // Seat taken: ask the current DJ
        io.to(personalRoom(room.djId)).emit('dj_request', {
            requesterId: socket.userId,
            requesterName: socket.user?.username || 'A user'
        });
    }
};

const handleApproveDj = async (io, socket, { roomId, targetUserId, targetSocketId }) => {
    const targetId = targetUserId || targetSocketId; // legacy field name support

    // Only a DJ can hand over (their own) seat
    const newRoom = await handOverSeat(roomId, socket.userId, targetId);
    if (!newRoom) return;
    const targetName = newRoom.usernames?.[targetId] || 'A user';

    emitRoomState(io, roomId, newRoom);
    systemMessage(io, roomId, `${targetName} is now ${newRoom.settings.djCount > 1 ? 'one of the DJs' : 'the DJ'}`);
    startIfIdle(io, roomId);
};

/** Personal lists: give up a rotation seat (not the last one). */
const handleLeaveDjSeat = async (io, socket, { roomId } = {}) => {
    const room = await leaveSeat(roomId, socket.userId);
    if (!room) return;
    emitRoomState(io, roomId, room);
    systemMessage(io, roomId, `${socket.user?.username || 'A user'} left the DJ rotation`);
};

// --- Stealing the seat ---

const stealTimers = new Map(); // roomId -> pending round resolution

const handleStealDj = async (io, socket, { roomId } = {}) => {
    const result = await stealBid(roomId, socket.userId);
    if (!result) return;
    if (!result.ok) {
        socket.emit('error_message', { message: result.reason });
        return;
    }
    emitRoomState(io, roomId, result.room);

    if (!result.first) return;
    systemMessage(io, roomId, `🏴‍☠️ ${socket.user?.username || 'Someone'} is stealing a DJ seat! ${STEAL_WINDOW_MS / 1000} s to jump in`);
    const uid = result.room.currentVideo.uid;
    clearTimeout(stealTimers.get(roomId));
    stealTimers.set(roomId, setTimeout(async () => {
        stealTimers.delete(roomId);
        try {
            const outcome = await resolveSteal(roomId, uid);
            if (!outcome) return;
            const name = (id) => outcome.room.usernames?.[id] || 'Someone';
            const others = outcome.bidders > 1 ? ` (beat ${outcome.bidders - 1} other${outcome.bidders > 2 ? 's' : ''})` : '';
            systemMessage(io, roomId, outcome.victim
                ? `🏴‍☠️ ${name(outcome.winner)} stole ${name(outcome.victim)}'s DJ seat${others}: they take over with the next song`
                : `🏴‍☠️ ${name(outcome.winner)} grabbed a free DJ seat${others}`);
            emitRoomState(io, roomId, outcome.room);
        } catch (err) {
            console.error('[Controller] steal resolution failed:', err);
        }
    }, STEAL_WINDOW_MS));
};

// --- Room options (owner) ---

const handleUpdateRoomSettings = async (io, socket, { roomId, name, settings } = {}) => {
    const result = await updateSettings(roomId, socket.userId, { name, settings });
    if (!result) return;
    if (result.error) {
        socket.emit('error_message', { message: result.error });
        return;
    }
    emitRoomState(io, roomId, result.room);
    // Decorating the den is one update per tap: everyone sees it, the chat needn't say so
    if (result.decorOnly) return;
    systemMessage(io, roomId, 'The owner updated the room options');
    broadcastRoomList(io);
    if (result.room.settings.personalLists) sendMyList(io, roomId, socket.userId);
    startIfIdle(io, roomId);
};

const handleRegenerateInviteCode = async (io, socket, { roomId } = {}) => {
    const result = await regenerateInviteCode(roomId, socket.userId);
    if (!result) return;
    if (result.error) {
        socket.emit('error_message', { message: result.error });
        return;
    }
    emitRoomState(io, roomId, result.room);
};

// --- Personal lists ---

const NOT_IN_LISTS_ROOM = 'This room has no personal lists.';

/** People whose playlist is being looked up: one at a time each. */
const lookingUp = new Set();

/** The songs of a playlist link, telling only the sender how it goes. Null = nothing to add, and they know why. */
const loadPlaylist = async (socket, playlistId) => {
    const tell = (text) => socket.emit('message', { id: `sys-${crypto.randomUUID()}`, system: true, text, timestamp: Date.now() });
    if (lookingUp.has(socket.userId)) {
        socket.emit('error_message', { message: 'Your last playlist is still loading.' });
        return null;
    }
    lookingUp.add(socket.userId);
    try {
        const playlist = await fetchPlaylist(playlistId, count => tell(`Looking up ${count} songs on YouTube…`));
        if (!playlist) {
            socket.emit('error_message', { message: 'Could not load that playlist. It may be private or empty.' });
            return null;
        }
        const { songs, missing } = playlist;
        if (!songs.length) {
            socket.emit('error_message', { message: missing ? 'None of those songs were found on YouTube.' : 'Could not load that playlist. It may be private or empty.' });
            return null;
        }
        if (missing) tell(`${missing} of ${songs.length + missing} songs were not found on YouTube and were left out.`);
        return songs;
    } finally {
        lookingUp.delete(socket.userId);
    }
};

/**
 * Personal lists: start the rotation when the room is idle and someone's list
 * has songs. (Shared-queue rooms wait for the DJ, as they always did.)
 */
const startIfIdle = async (io, roomId) => {
    const room = await getRoom(roomId);
    if (room?.settings?.personalLists && !room.currentVideo && room.queue.length && !cinemaLoading.has(roomId)) {
        await advance(io, roomId);
    }
};

const afterListChange = async (io, roomId, room) => {
    emitRoomState(io, roomId, room);
    analyzeUpcoming(io, roomId);
    await startIfIdle(io, roomId);
};

const handleListAdd = async (io, socket, { roomId, videoId } = {}) => {
    if (typeof videoId !== 'string' || !/^[\w-]{11}$/.test(videoId)) return;
    const result = await listAdd(roomId, socket.userId, videoId);
    if (result?.error === 'not_embeddable') return socket.emit('error_message', { message: NOT_EMBEDDABLE_MESSAGE });
    if (!result) return socket.emit('error_message', { message: NOT_IN_LISTS_ROOM });
    if (!result.room) return socket.emit('error_message', { message: 'Your list is full.' });
    await afterListChange(io, roomId, result.room);
};

const handleListAddPlaylist = async (io, socket, { roomId, playlistId } = {}) => {
    if (!playlistId || typeof playlistId !== 'string') return;
    const songs = await loadPlaylist(socket, playlistId);
    if (!songs) return;
    const result = await listAddMany(roomId, socket.userId, songs);
    if (!result) return socket.emit('error_message', { message: NOT_IN_LISTS_ROOM });
    if (!result.room) return socket.emit('error_message', { message: 'Your list is full.' });
    await afterListChange(io, roomId, result.room);
};

/** Append a list saved to the user's account. */
const handleListImport = async (io, socket, { roomId, listId } = {}) => {
    if (typeof listId !== 'string' || socket.user?.isGuest) return;
    const saved = await savedListRepository.findList(listId, socket.userId).catch(() => null);
    if (!saved) return socket.emit('error_message', { message: 'That saved list was not found.' });
    const result = await listAddMany(roomId, socket.userId, saved.items || []);
    if (!result) return socket.emit('error_message', { message: NOT_IN_LISTS_ROOM });
    if (!result.room) return socket.emit('error_message', { message: 'Your list is full.' });
    await afterListChange(io, roomId, result.room);
};

const handleListRemove = async (io, socket, { roomId, uid } = {}) => {
    const room = await listRemove(roomId, socket.userId, uid);
    if (room) await afterListChange(io, roomId, room);
};

const handleListMove = async (io, socket, { roomId, uid, toIndex } = {}) => {
    const room = await listMove(roomId, socket.userId, uid, toIndex);
    if (room) await afterListChange(io, roomId, room);
};

const handleListClear = async (io, socket, { roomId } = {}) => {
    const room = await listClear(roomId, socket.userId);
    if (room) await afterListChange(io, roomId, room);
};

const handleListGet = async (io, socket, { roomId } = {}) => {
    if (inRoom(socket, roomId)) await sendMyList(io, roomId, socket.userId);
};

const handleDenyDj = async (io, socket, { roomId, targetUserId, targetSocketId }) => {
    const room = await getRoom(roomId);
    if (!room) return;

    if (room.djId && room.djId !== socket.userId) return;

    io.to(personalRoom(targetUserId || targetSocketId)).emit('dj_denied');
};

// --- Playback (DJ only) ---

const requireDj = async (roomId, userId) => {
    const room = await getRoom(roomId);
    return room && room.djId === userId;
};

const NOT_EMBEDDABLE_MESSAGE =
    'That video can\'t be played here — its owner blocked playback outside YouTube (or it\'s age-restricted). Try a different upload of the track.';

const TRACKS_OFF = 'This room only shows films: use Cinema.';

const handlePlayVideo = async (io, socket, { roomId, videoId }) => {
    if (!await requireDj(roomId, socket.userId)) return;
    if (!allowsTracks((await getRoom(roomId))?.settings)) return socket.emit('error_message', { message: TRACKS_OFF });

    const result = await playVideo(roomId, videoId);
    if (!result) return;
    if (result.error === 'not_embeddable') {
        socket.emit('error_message', { message: NOT_EMBEDDABLE_MESSAGE });
        return;
    }

    emitRoomState(io, roomId, result.room);
    systemMessage(io, roomId, `Now playing: ${result.room.currentVideo.title}`, trackCard(result.room.currentVideo));
    analyzeUpcoming(io, roomId);
};

const handlePauseVideo = async (io, socket, { roomId, position, uid }) => {
    if (!await requireDj(roomId, socket.userId)) return;

    const room = await pauseVideo(roomId, position, uid);
    if (room) emitRoomState(io, roomId, room);
};

const handleResumeVideo = async (io, socket, { roomId, position }) => {
    if (!await requireDj(roomId, socket.userId)) return;

    const room = await resumeVideo(roomId, position);
    if (room) emitRoomState(io, roomId, room);
};

const handleSeekVideo = async (io, socket, { roomId, position, uid }) => {
    if (!await requireDj(roomId, socket.userId)) return;

    const room = await seekVideo(roomId, position, uid);
    if (room) emitRoomState(io, roomId, room);
};

const handleVideoEnded = async (io, socket, { roomId, videoId }) => {
    if (!await requireDj(roomId, socket.userId)) return;

    // A stale "ended" (e.g. from the outgoing deck of a mix) must not skip the
    // track that is now playing. Older clients send no videoId.
    const current = (await getRoom(roomId))?.currentVideo;
    if (videoId && current && current.videoId !== videoId) return;

    if (current?.kind === 'cinema') systemMessage(io, roomId, `🎬 Finished: ${current.title}`);
    await advance(io, roomId, socket);
};

const handlePlayNext = async (io, socket, { roomId }) => {
    // Skip: same as video_ended but explicit (no stale-videoId check)
    await handleVideoEnded(io, socket, { roomId });
};

// DJ's player reported the current video can't play (embed blocked, deleted,
// region-locked…). Verify it's still the current track, then skip past it.
const handleVideoError = async (io, socket, { roomId, videoId }) => {
    if (!await requireDj(roomId, socket.userId)) return;

    const room = await getRoom(roomId);
    if (!room || !room.currentVideo || room.currentVideo.videoId !== videoId) return;

    const skippedTitle = room.currentVideo.title || videoId;
    systemMessage(io, roomId, `Skipped "${skippedTitle}" — YouTube won't play it in embedded players.`);
    await advance(io, roomId, socket);
};

// --- Queue (anyone can add, DJ can remove) ---

const handleAddToQueue = async (io, socket, { roomId, videoId }) => {
    const existing = await getRoom(roomId);
    if (!existing || !existing.users.includes(socket.userId)) return;
    if (!allowsTracks(existing.settings)) return socket.emit('error_message', { message: TRACKS_OFF });
    // Personal lists: songs go to the sender's own list
    if (existing.settings.personalLists) return handleListAdd(io, socket, { roomId, videoId });

    // If nothing is playing and the DJ queues a song, just play it
    if (!existing.currentVideo && existing.djId === socket.userId) {
        return handlePlayVideo(io, socket, { roomId, videoId });
    }

    const result = await addToQueue(roomId, videoId);
    if (!result) return;
    if (result.error === 'not_embeddable') {
        socket.emit('error_message', { message: NOT_EMBEDDABLE_MESSAGE });
        return;
    }

    emitRoomState(io, roomId, result.room);
    const added = result.room.queue[result.room.queue.length - 1];
    systemMessage(io, roomId, `${socket.user?.username || 'A user'} queued: ${added.title}`);
    analyzeUpcoming(io, roomId);
};

const handleAddPlaylistToQueue = async (io, socket, { roomId, playlistId }) => {
    const existing = await getRoom(roomId);
    if (!existing || !existing.users.includes(socket.userId)) return;
    if (!playlistId || typeof playlistId !== 'string') return;
    if (!allowsTracks(existing.settings)) return socket.emit('error_message', { message: TRACKS_OFF });
    if (existing.settings.personalLists) return handleListAddPlaylist(io, socket, { roomId, playlistId });

    const songs = await loadPlaylist(socket, playlistId);
    if (!songs) return;
    const result = await addPlaylistToQueue(roomId, songs);
    if (!result) return;

    let room = result.room;
    // If nothing is playing and the DJ queued the playlist, start the first track
    // (not while a film loads: the screen is empty then, but the next item couldn't start)
    if (!room.currentVideo && room.djId === socket.userId && !cinemaLoading.has(roomId)) {
        const next = await playNext(roomId);
        // A film queued earlier comes first: load it instead
        if (next?.nextCinema) {
            emitRoomState(io, roomId, next);
            startCinema(io, roomId, next.nextCinema.request);
            return;
        }
        room = next || room;
    }

    emitRoomState(io, roomId, room);
    systemMessage(io, roomId, `${socket.user?.username || 'A user'} queued ${result.added} tracks from a playlist`);
    if (room.currentVideo && !result.room.currentVideo) {
        systemMessage(io, roomId, `Now playing: ${room.currentVideo.title}`, trackCard(room.currentVideo));
    }
    analyzeUpcoming(io, roomId);
};

const handleRemoveFromQueue = async (io, socket, { roomId, index }) => {
    if (!await requireDj(roomId, socket.userId)) return;

    const room = await removeFromQueue(roomId, index);
    if (room) {
        emitRoomState(io, roomId, room);
        analyzeUpcoming(io, roomId);
    }
};

const handleMoveInQueue = async (io, socket, { roomId, uid, toIndex } = {}) => {
    if (!await requireDj(roomId, socket.userId)) return;

    const room = await moveInQueue(roomId, uid, toIndex);
    if (room) {
        emitRoomState(io, roomId, room);
        analyzeUpcoming(io, roomId);
    }
};

const handleClearQueue = async (io, socket, { roomId } = {}) => {
    if (!await requireDj(roomId, socket.userId)) return;

    const room = await clearQueue(roomId);
    if (room) {
        emitRoomState(io, roomId, room);
        systemMessage(io, roomId, `${socket.user?.username || 'The DJ'} cleared the queue`);
        analyzeUpcoming(io, roomId);
    }
};

// --- DJ mix (DJ only) ---

// DJ mix applies to songs only: YouTube-video and film rooms have none
const requireMixDj = async (roomId, userId) => {
    const room = await getRoom(roomId);
    return !!room && room.djId === userId && allowsMix(room.settings);
};

const handleUpdateMixSettings = async (io, socket, { roomId, settings }) => {
    if (!await requireMixDj(roomId, socket.userId)) return;

    const room = await updateMixSettings(roomId, settings);
    if (room) emitRoomState(io, roomId, room);
};

const handleSetTransitions = async (io, socket, { roomId, transitions }) => {
    if (!await requireMixDj(roomId, socket.userId)) return;

    const room = await setTransitions(roomId, transitions);
    if (room) emitRoomState(io, roomId, room);
};

const handleSetTrackMeta = async (io, socket, { roomId, uid, bpm, key }) => {
    if (!await requireDj(roomId, socket.userId)) return;

    const room = await setTrackMeta(roomId, uid, { bpm, key });
    if (room) emitRoomState(io, roomId, room);
};

const announceMix = (io, roomId, room) => {
    systemMessage(io, roomId, `Mixing into: ${room.currentVideo.title}`, trackCard(room.currentVideo));
    analyzeUpcoming(io, roomId);
};

// The DJ's client decides *when* to mix (it knows the track duration) and arms
// it here ahead of time; the server starts it (see armMixTimer).
const handlePlanMix = async (io, socket, { roomId, plan = null } = {}) => {
    if (!await requireMixDj(roomId, socket.userId)) return;

    const room = await planMix(roomId, plan);
    if (room) emitRoomState(io, roomId, room);
};

// Clients that time their own mixes (apps from before plan_mix) start them just
// ahead of time with start_transition / set_tempo.
const handleStartTransition = async (io, socket, { roomId, fromVideoId, startAt, transition }) => {
    if (!await requireDj(roomId, socket.userId)) return;

    const room = await startTransition(roomId, { fromVideoId, startAt, transition });
    if (!room) return;

    emitRoomState(io, roomId, room);
    announceMix(io, roomId, room);
};

const handleSetTempo = async (io, socket, { roomId, uid, at, length, rate } = {}) => {
    if (!await requireDj(roomId, socket.userId)) return;

    const room = await setTempo(roomId, { uid, at, length, rate });
    if (room) emitRoomState(io, roomId, room);
};

// --- Cinema mode (DJ only) ---

// Rooms with a torrent being resolved right now (one at a time per room)
const cinemaLoading = new Set();

const cleanText = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const cleanInt = (v, min, max) => (Number.isInteger(v) && v >= min && v <= max ? v : null);
const cleanImage = (v) => {
    if (typeof v !== 'string' || v.length > 500) return null;
    try {
        return new URL(v).protocol === 'https:' ? v : null;
    } catch {
        return null;
    }
};

/**
 * Validates a cinema_play request:
 * { roomId, title, type, imdbId, season?, episode?, poster?, background?,
 *   stream: { infoHash, fileIdx?, sources?, filename?, quality? } }
 */
const sanitizeCinemaRequest = (data = {}) => {
    const stream = data.stream || {};
    if (typeof stream.infoHash !== 'string' || !/^[0-9a-f]{40}$/i.test(stream.infoHash)) return null;
    const type = data.type === 'series' ? 'series' : 'movie';
    const season = type === 'series' ? cleanInt(data.season, 0, 9999) : null;
    const episode = type === 'series' ? cleanInt(data.episode, 0, 9999) : null;
    const title = cleanText(data.title, 200) || 'Untitled';
    return {
        title: type === 'series' && season !== null && episode !== null
            ? `${title} · S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`
            : title,
        type,
        imdbId: typeof data.imdbId === 'string' && /^tt\d{5,10}$/.test(data.imdbId) ? data.imdbId : null,
        season,
        episode,
        poster: cleanImage(data.poster),
        background: cleanImage(data.background),
        stream: {
            infoHash: stream.infoHash.toLowerCase(),
            fileIdx: cleanInt(stream.fileIdx, 0, 100000),
            sources: Array.isArray(stream.sources)
                ? stream.sources.filter(s => typeof s === 'string' && s.startsWith('tracker:') && s.length < 300).slice(0, 30)
                : [],
            filename: cleanText(stream.filename, 300),
            quality: cleanText(stream.quality, 60) || null,
        }
    };
};

/**
 * Resolve a (sanitised) cinema request's torrent and put it on screen.
 * Failures are reported to `socket` when given (the DJ who picked it) and in
 * the chat. Returns false when the film couldn't be loaded (the caller may
 * move on to the next item); true when it is on screen, or was dropped
 * because something else started playing while the torrent loaded.
 */
const startCinema = async (io, roomId, req, socket = null) => {
    if (cinemaLoading.has(roomId)) {
        socket?.emit('error_message', { message: 'Still loading the previous torrent, hang on…' });
        return false;
    }
    cinemaLoading.add(roomId);
    try {
        return await loadCinema(io, roomId, req, socket);
    } finally {
        cinemaLoading.delete(roomId);
    }
};

const loadCinema = async (io, roomId, req, socket) => {
    // What is on screen now; if it changes while the torrent loads, the film is stale
    const expectedUid = (await getRoom(roomId))?.currentVideo?.uid ?? null;

    const magnet = magnetFromStream({
        infoHash: req.stream.infoHash,
        sources: req.stream.sources,
        behaviorHints: req.stream.filename ? { filename: req.stream.filename } : undefined,
    });

    io.to(roomId).emit('cinema_loading', { title: req.title, poster: req.poster });
    systemMessage(io, roomId, `🎬 Loading ${req.title}…`);

    let file;
    try {
        file = await torrentEngine.prepare(magnet, {
            fileIdx: req.stream.fileIdx ?? undefined,
            season: req.season || 0,
            episode: req.episode || 0,
        });
    } catch (err) {
        console.error('[Cinema] prepare failed:', err.message);
        io.to(roomId).emit('cinema_loading', null);
        systemMessage(io, roomId, `🎬 Couldn't load ${req.title}: ${err.message}`);
        socket?.emit('error_message', { message: `Couldn't load that torrent: ${err.message}. Try another stream (more seeders helps).` });
        return false;
    }

    await rememberMagnet(file.infoHash, magnet);

    const streamPath = `/api/cinema/stream/${file.infoHash}/${file.fileIdx}/${encodeURIComponent(file.fileName)}`;
    const conversion = await audioConverter.probe(localUrl(streamPath));

    const room = await playCinema(roomId, {
        expectedUid,
        title: req.title,
        cinema: {
            infoHash: file.infoHash,
            fileIdx: file.fileIdx,
            fileName: file.fileName,
            size: file.size,
            mime: file.mime,
            streamPath,
            // Set when browsers can't decode the film's sound (see audioConverter)
            converted: conversion && {
                path: `${streamPath}/converted/${conversion.audioIdx}`,
                duration: conversion.duration,
                tsOffset: conversion.tsOffset,
                mime: conversion.mime,
            },
            type: req.type,
            imdbId: req.imdbId,
            season: req.season,
            episode: req.episode,
            poster: req.poster,
            background: req.background,
            quality: req.stream.quality,
        }
    });
    io.to(roomId).emit('cinema_loading', null);
    if (!room) return false;
    if (room.superseded) {
        console.log(`[Cinema] ${roomId}: dropped ${req.title}, something else started playing while it loaded`);
        return true;
    }

    emitRoomState(io, roomId, room);
    systemMessage(io, roomId, `🎬 Now showing: ${req.title} — the DJ starts it when everyone's ready`);
    return true;
};

/**
 * Play whatever is next in the queue: a track right away, a film once its
 * torrent is resolved. A film that won't load is skipped (a few at most).
 */
const advance = async (io, roomId, socket = null) => {
    for (let attempt = 0; attempt < 5; attempt++) {
        // A film taken off the queue now couldn't start (one load per room) and would be lost
        if (cinemaLoading.has(roomId)) {
            socket?.emit('error_message', { message: 'Still loading the previous torrent, hang on…' });
            return;
        }
        const room = await playNext(roomId);
        if (!room) return;
        emitRoomState(io, roomId, room);

        if (room.nextCinema) {
            if (await startCinema(io, roomId, room.nextCinema.request)) return;
            continue;
        }
        if (room.currentVideo) systemMessage(io, roomId, `Now playing: ${room.currentVideo.title}`, trackCard(room.currentVideo));
        analyzeUpcoming(io, roomId);
        return;
    }
};

const cinemaDisabled = async (socket, roomId) => {
    if (!cinemaCatalog.isEnabled()) {
        socket.emit('error_message', { message: 'Cinema mode is not enabled on this server.' });
        return true;
    }
    if (!allowsCinema((await getRoom(roomId))?.settings)) {
        socket.emit('error_message', { message: 'This room has no Cinema mode.' });
        return true;
    }
    return false;
};

/** DJ: play a film / episode now. */
const handleCinemaPlay = async (io, socket, data = {}) => {
    if (await cinemaDisabled(socket, data.roomId)) return;
    if (!await requireDj(data.roomId, socket.userId)) return;

    const req = sanitizeCinemaRequest(data);
    if (req) await startCinema(io, data.roomId, req, socket);
};

/** Anyone in the room: queue a film / episode (played right away if the DJ queues it into an idle room). */
const handleCinemaQueue = async (io, socket, data = {}) => {
    if (await cinemaDisabled(socket, data.roomId)) return;
    const { roomId } = data;
    const existing = await getRoom(roomId);
    if (!existing || !existing.users.includes(socket.userId)) return;

    const req = sanitizeCinemaRequest(data);
    if (!req) return;

    if (!existing.currentVideo && existing.queue.length === 0 && existing.djId === socket.userId) {
        await startCinema(io, roomId, req, socket);
        return;
    }

    const room = await addCinemaToQueue(roomId, req);
    if (!room) return;
    emitRoomState(io, roomId, room);
    systemMessage(io, roomId, `${socket.user?.username || 'A user'} queued: 🎬 ${req.title}`);
};

const handleCinemaStop = async (io, socket, { roomId } = {}) => {
    if (!await requireDj(roomId, socket.userId)) return;
    const room = await stopCinema(roomId);
    if (!room) return;
    emitRoomState(io, roomId, room);
    systemMessage(io, roomId, '🎬 Cinema mode ended');
};

// --- Chat ---

// Only members of the room (sockets that joined it) may chat or react there
const inRoom = (socket, roomId) => typeof roomId === 'string' && (!socket.rooms || socket.rooms.has(roomId));

/** A text, GIF and / or uploaded-image message: { roomId, text?, gif?, gifQuery?, image? }. */
const handleSendMessage = async (io, socket, { roomId, text, gif, gifQuery, image } = {}) => {
    if (!inRoom(socket, roomId)) return;
    const message = await chatService.addMessage(
        roomId,
        { userId: socket.userId, username: socket.user?.username },
        { text, gif, image }
    );
    if (!message) return;
    io.to(roomId).emit('message', message);
    if (message.gif) gifService.registerShare({ slug: message.gif.slug, q: gifQuery, userId: socket.userId });
};

/** Toggle the sender's emoji reaction on a message: { roomId, messageId, emoji }. */
const handleReact = async (io, socket, { roomId, messageId, emoji } = {}) => {
    if (!inRoom(socket, roomId)) return;
    const result = await chatService.toggleReaction(roomId, messageId, emoji, socket.userId);
    if (result) io.to(roomId).emit('message_reactions', result);
};

/** Shortest time between two acts of one person, ms. */
const PLAY_GAP_MS = 100;
/** The rocket and the owl take this long before they can go again, ms. */
const FLIGHT_MS = { launch: 3000, owl: 5000 };
const flying = new Set();

/** Something to do in the room's world: { roomId, act, …the act's fields } (see roomPlay.js). Everyone in the room gets it. */
const handleRoomPlay = async (io, socket, { roomId, ...input } = {}) => {
    const now = Date.now();
    if (!inRoom(socket, roomId) || now - (socket.playedAt || 0) < PLAY_GAP_MS) return;
    const act = parseAct(input);
    if (!act) return;
    socket.playedAt = now;
    const username = socket.user?.username || 'Someone';

    if ((await getRoom(roomId))?.settings.theme.style !== styleOf(act.act)) return;
    if (FLIGHT_MS[act.act]) {
        const flight = `${act.act} ${roomId}`;
        if (flying.has(flight)) return;
        flying.add(flight);
        setTimeout(() => flying.delete(flight), FLIGHT_MS[act.act]).unref();
    }
    if (KEPT.includes(act.act)) {
        const room = await playInRoom(roomId, act);
        if (!room) return;
        emitRoomState(io, roomId, room);
    }
    io.to(roomId).emit('room_play', { ...act, userId: socket.userId, username });
};

module.exports = {
    personalRoom,
    handleCreateRoom,
    handleGetRooms,
    handleDeleteRoom,
    handleJoinRoom,
    handleLeaveRoom,
    handleDisconnect,
    handleRequestDj,
    handleApproveDj,
    handleDenyDj,
    handlePlayVideo,
    handlePauseVideo,
    handleResumeVideo,
    handleSeekVideo,
    handleVideoEnded,
    handlePlayNext,
    handleVideoError,
    handleAddToQueue,
    handleAddPlaylistToQueue,
    handleRemoveFromQueue,
    handleMoveInQueue,
    handleClearQueue,
    handleUpdateMixSettings,
    handleSetTransitions,
    handleSetTrackMeta,
    handlePlanMix,
    handleStartTransition,
    handleSetTempo,
    handleSendMessage,
    handleReact,
    handleRoomPlay,
    handleCinemaPlay,
    handleCinemaQueue,
    handleCinemaStop,
    handleLeaveDjSeat,
    handleStealDj,
    handleUpdateRoomSettings,
    handleRegenerateInviteCode,
    handleListAdd,
    handleListAddPlaylist,
    handleListImport,
    handleListRemove,
    handleListMove,
    handleListClear,
    handleListGet,
    sanitizeCinemaRequest
};
