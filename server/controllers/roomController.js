const crypto = require('crypto');
const {
    getRoom,
    getAllRooms,
    createRoom,
    deleteRoom,
    joinRoom,
    syncRoomState,
    setDj,
    playVideo,
    pauseVideo,
    resumeVideo,
    seekVideo,
    addToQueue,
    addPlaylistToQueue,
    removeFromQueue,
    moveInQueue,
    playNext,
    updateMixSettings,
    setTransitions,
    setTrackMeta,
    startTransition,
    setTempo,
    applyAnalysis,
    pendingAnalysis,
    playCinema,
    stopCinema,
    addCinemaToQueue
} = require('../services/roomService');
const cinemaCatalog = require('../services/cinema/catalogService');
const torrentEngine = require('../services/cinema/torrentEngine');
const { magnetFromStream } = require('../services/cinema/stremio');
const { rememberMagnet } = require('./cinemaController');
const analysisService = require('../services/analysisService');
const chatService = require('../services/chatService');
const gifService = require('../services/gifService');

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
const emitRoomState = (io, roomId, room) => {
    io.to(roomId).emit('room_state', room && {
        ...room,
        audioAvailable: analysisService.isEnabled(),
        cinemaAvailable: cinemaCatalog.isEnabled()
    });
};

const systemMessage =(io, roomId, text) => {
    io.to(roomId).emit('message', { id: `sys-${crypto.randomUUID()}`, system: true, text, timestamp: Date.now() });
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

const handleCreateRoom = async (io, socket, { roomId, name, style }) => {
    await createRoom(roomId, socket.userId, name, style);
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

const handleJoinRoom = async (io, socket, { roomId }) => {
    socket.join(roomId);

    const username = socket.user?.username || 'User';

    await joinRoom(roomId, socket.userId, username);
    const room = await sanitizeRoom(io, roomId);

    console.log(`[Controller] ${username} (${socket.userId}) joined room ${roomId}`);

    // Recent chat (with reactions) for the joiner, before the "joined" notice
    socket.emit('chat_history', { roomId, messages: await chatService.getHistory(roomId) });

    systemMessage(io, roomId, `${username} joined the room`);
    emitRoomState(io, roomId, room);
    broadcastRoomList(io);
    analyzeUpcoming(io, roomId);
};

const removeUserFromRoom = async (io, socket, roomId, excludeSocketId) => {
    const room = await sanitizeRoom(io, roomId, excludeSocketId);
    if (!room) return;

    const username = socket.user?.username || 'A user';
    systemMessage(io, roomId, `${username} left the room`);
    emitRoomState(io, roomId, room);
    broadcastRoomList(io);
};

const handleLeaveRoom = async (io, socket, { roomId }) => {
    socket.leave(roomId);
    await removeUserFromRoom(io, socket, roomId, socket.id);
};

const handleDisconnect = async (io, socket) => {
    for (const roomId of socket.rooms) {
        if (roomId === socket.id || roomId === socket.userId) continue;
        console.log(`[Controller] ${socket.userId} disconnecting from ${roomId}`);
        await removeUserFromRoom(io, socket, roomId, socket.id);
    }
};

// --- DJ Request Flow ---

const handleRequestDj = async (io, socket, { roomId }) => {
    const room = await sanitizeRoom(io, roomId);
    if (!room) return;

    if (room.djId && room.djId !== socket.userId) {
        // Seat taken: ask the current DJ
        io.to(room.djId).emit('dj_request', {
            requesterId: socket.userId,
            requesterName: socket.user?.username || 'A user'
        });
    } else if (!room.djId) {
        // Seat empty: auto-approve
        const newRoom = await setDj(roomId, socket.userId);
        emitRoomState(io, roomId, newRoom);
        systemMessage(io, roomId, `${socket.user?.username || 'A user'} is now the DJ`);
    }
};

const handleApproveDj = async (io, socket, { roomId, targetUserId, targetSocketId }) => {
    const room = await getRoom(roomId);
    if (!room) return;

    // Only the current DJ can hand over the seat
    if (room.djId && room.djId !== socket.userId) return;

    const targetId = targetUserId || targetSocketId; // legacy field name support
    if (!room.users.includes(targetId)) return;

    const newRoom = await setDj(roomId, targetId);
    const targetName = newRoom.usernames?.[targetId] || 'A user';

    emitRoomState(io, roomId, newRoom);
    systemMessage(io, roomId, `${targetName} is now the DJ`);
};

const handleDenyDj = async (io, socket, { roomId, targetUserId, targetSocketId }) => {
    const room = await getRoom(roomId);
    if (!room) return;

    if (room.djId && room.djId !== socket.userId) return;

    io.to(targetUserId || targetSocketId).emit('dj_denied');
};

// --- Playback (DJ only) ---

const requireDj = async (roomId, userId) => {
    const room = await getRoom(roomId);
    return room && room.djId === userId;
};

const NOT_EMBEDDABLE_MESSAGE =
    'That video can\'t be played here — its owner blocked playback outside YouTube (or it\'s age-restricted). Try a different upload of the track.';

const handlePlayVideo = async (io, socket, { roomId, videoId }) => {
    if (!await requireDj(roomId, socket.userId)) return;

    const result = await playVideo(roomId, videoId);
    if (!result) return;
    if (result.error === 'not_embeddable') {
        socket.emit('error_message', { message: NOT_EMBEDDABLE_MESSAGE });
        return;
    }

    emitRoomState(io, roomId, result.room);
    systemMessage(io, roomId, `Now playing: ${result.room.currentVideo.title}`);
    analyzeUpcoming(io, roomId);
};

const handlePauseVideo = async (io, socket, { roomId, position }) => {
    if (!await requireDj(roomId, socket.userId)) return;

    const room = await pauseVideo(roomId, position);
    if (room) emitRoomState(io, roomId, room);
};

const handleResumeVideo = async (io, socket, { roomId, position }) => {
    if (!await requireDj(roomId, socket.userId)) return;

    const room = await resumeVideo(roomId, position);
    if (room) emitRoomState(io, roomId, room);
};

const handleSeekVideo = async (io, socket, { roomId, position }) => {
    if (!await requireDj(roomId, socket.userId)) return;

    const room = await seekVideo(roomId, position);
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

    const result = await addPlaylistToQueue(roomId, playlistId);
    if (!result || !result.room) {
        socket.emit('error_message', { message: 'Could not load that playlist. It may be private or empty.' });
        return;
    }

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
        systemMessage(io, roomId, `Now playing: ${room.currentVideo.title}`);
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

// --- DJ mix (DJ only) ---

const handleUpdateMixSettings = async (io, socket, { roomId, settings }) => {
    if (!await requireDj(roomId, socket.userId)) return;

    const room = await updateMixSettings(roomId, settings);
    if (room) emitRoomState(io, roomId, room);
};

const handleSetTransitions = async (io, socket, { roomId, transitions }) => {
    if (!await requireDj(roomId, socket.userId)) return;

    const room = await setTransitions(roomId, transitions);
    if (room) emitRoomState(io, roomId, room);
};

const handleSetTrackMeta = async (io, socket, { roomId, uid, bpm, key }) => {
    if (!await requireDj(roomId, socket.userId)) return;

    const room = await setTrackMeta(roomId, uid, { bpm, key });
    if (room) emitRoomState(io, roomId, room);
};

// The DJ's client decides *when* to mix (it knows the track duration); the
// server validates, schedules it on the shared clock and broadcasts.
const handleStartTransition = async (io, socket, { roomId, fromVideoId, startAt, transition }) => {
    if (!await requireDj(roomId, socket.userId)) return;

    const room = await startTransition(roomId, { fromVideoId, startAt, transition });
    if (!room) return;

    emitRoomState(io, roomId, room);
    systemMessage(io, roomId, `Mixing into: ${room.currentVideo.title}`);
    analyzeUpcoming(io, roomId);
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

    const room = await playCinema(roomId, {
        expectedUid,
        title: req.title,
        cinema: {
            infoHash: file.infoHash,
            fileIdx: file.fileIdx,
            fileName: file.fileName,
            size: file.size,
            mime: file.mime,
            streamPath: `/api/cinema/stream/${file.infoHash}/${file.fileIdx}/${encodeURIComponent(file.fileName)}`,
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
        if (room.currentVideo) systemMessage(io, roomId, `Now playing: ${room.currentVideo.title}`);
        analyzeUpcoming(io, roomId);
        return;
    }
};

const cinemaDisabled = (socket) => {
    if (cinemaCatalog.isEnabled()) return false;
    socket.emit('error_message', { message: 'Cinema mode is not enabled on this server.' });
    return true;
};

/** DJ: play a film / episode now. */
const handleCinemaPlay = async (io, socket, data = {}) => {
    if (cinemaDisabled(socket)) return;
    if (!await requireDj(data.roomId, socket.userId)) return;

    const req = sanitizeCinemaRequest(data);
    if (req) await startCinema(io, data.roomId, req, socket);
};

/** Anyone in the room: queue a film / episode (played right away if the DJ queues it into an idle room). */
const handleCinemaQueue = async (io, socket, data = {}) => {
    if (cinemaDisabled(socket)) return;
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

/** A text and/or GIF message: { roomId, text?, gif?, gifQuery? }. */
const handleSendMessage = async (io, socket, { roomId, text, gif, gifQuery } = {}) => {
    if (!inRoom(socket, roomId)) return;
    const message = await chatService.addMessage(
        roomId,
        { userId: socket.userId, username: socket.user?.username },
        { text, gif }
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

module.exports = {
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
    handleUpdateMixSettings,
    handleSetTransitions,
    handleSetTrackMeta,
    handleStartTransition,
    handleSetTempo,
    handleSendMessage,
    handleReact,
    handleCinemaPlay,
    handleCinemaQueue,
    handleCinemaStop,
    sanitizeCinemaRequest
};
