const {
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
    handleListGet
} = require('./controllers/roomController');

const { createGuest, getUser, updateUserSocket } = require('./services/userService');

// Resolve the connecting user: restore a session or create a guest.
const authenticate = async (socket) => {
    let user = null;
    const authData = socket.handshake.auth || {};

    // 1. Try to restore session
    if (authData.token && authData.userId) {
        const existingUser = await getUser(authData.userId);
        if (existingUser && existingUser.token === authData.token) {
            user = existingUser;
            console.log(`[Server] Restored session for ${user.username} (${user.userId})`);
        }
    }

    // 2. Create new if needed
    if (!user) {
        // Guests can't choose a name: picking one takes an account
        const username = `User-${socket.id.substring(0, 4)}`;

        user = await createGuest(username).catch(() => null);

        // Guest name collision: suffix a number instead of rejecting the connection
        for (let i = 0; i < 5 && !user; i++) {
            const candidate = `${username}${Math.floor(100 + Math.random() * 900)}`;
            user = await createGuest(candidate).catch(() => null);
        }

        if (!user) return null;
        console.log(`[Server] Created new user ${user.username} (${user.userId})`);
    }

    // 3. Update Mappings
    await updateUserSocket(user.userId, socket.id);
    return user;
};

const setupSocket = (io) => {
    // --- AUTHENTICATION ---
    // Done in middleware, not in an async 'connection' handler: Socket.IO only
    // processes client packets after middleware finishes, so events a client
    // emits right on connect (the room page's join_room) reach the handlers
    // below. Registering them after awaiting the DB dropped those events
    // whenever auth was slow.
    io.use(async (socket, next) => {
        try {
            const user = await authenticate(socket);
            if (!user) return next(new Error('Could not create a user session'));
            // 4. Attach to Socket
            socket.userId = user.userId;
            socket.user = user;
            next();
        } catch (e) {
            console.error('[Server] Socket auth failed:', e);
            next(new Error('Could not create a user session'));
        }
    });

    io.on('connection', (socket) => {
        const { user } = socket;

        // 5. Send Credentials to Client
        socket.emit('auth_success', {
            userId: user.userId,
            token: user.token,
            username: user.username,
            isGuest: !!user.isGuest
        });

        // 6. Join Personal User Room (for directed messaging to userId)
        socket.join(personalRoom(user.userId));

        // A handler that throws (malformed data, a database hiccup) is logged:
        // left unhandled, its rejection would end the process for everyone
        const on = (event, handler) => socket.on(event, async (data) => {
            try {
                await handler(io, socket, data ?? {});
            } catch (err) {
                console.error(`[Server] ${event} failed:`, err);
            }
        });

        // --- Time Sync (client clock calibration) ---
        socket.on('sync_time', (_data, callback) => {
            if (typeof callback === 'function') {
                callback({ serverTime: Date.now() });
            }
        });

        // --- Registry ---
        on('register_room', handleCreateRoom);
        on('delete_room', handleDeleteRoom);
        on('request_rooms', handleGetRooms);

        // --- Room Management ---
        on('join_room', handleJoinRoom);
        on('leave_room', handleLeaveRoom);

        // 'disconnecting' fires while socket.rooms is still populated
        on('disconnecting', handleDisconnect);

        // --- DJ / Host Logic ---
        on('request_dj', handleRequestDj);
        on('approve_dj', handleApproveDj);
        on('deny_dj', handleDenyDj);
        on('leave_dj_seat', handleLeaveDjSeat);
        on('steal_dj', handleStealDj);

        // --- Room options (owner only, validated server-side) ---
        on('update_room_settings', handleUpdateRoomSettings);
        on('regenerate_invite_code', handleRegenerateInviteCode);

        // --- Personal lists (each user's own; only they receive it, as 'my_list') ---
        on('list_add', handleListAdd);
        on('list_add_playlist', handleListAddPlaylist);
        on('list_import', handleListImport);
        on('list_remove', handleListRemove);
        on('list_move', handleListMove);
        on('list_clear', handleListClear);
        on('list_get', handleListGet);

        // --- Playback (validated server-side: DJ only) ---
        on('play_video', handlePlayVideo);
        on('pause_video', handlePauseVideo);
        on('resume_video', handleResumeVideo);
        on('seek_video', handleSeekVideo);
        on('video_ended', handleVideoEnded);
        on('play_next', handlePlayNext);
        on('video_error', handleVideoError);

        // --- Queue ---
        on('add_to_queue', handleAddToQueue);
        on('add_playlist_to_queue', handleAddPlaylistToQueue);
        on('remove_from_queue', handleRemoveFromQueue);
        on('move_in_queue', handleMoveInQueue);
        on('clear_queue', handleClearQueue);

        // --- DJ mix (validated server-side: DJ only) ---
        on('update_mix_settings', handleUpdateMixSettings);
        on('set_transitions', handleSetTransitions);
        on('set_track_meta', handleSetTrackMeta);
        on('plan_mix', handlePlanMix);
        on('start_transition', handleStartTransition);
        on('set_tempo', handleSetTempo);

        // --- Cinema mode (validated server-side: DJ only) ---
        on('cinema_play', handleCinemaPlay);
        on('cinema_queue', handleCinemaQueue);
        on('cinema_stop', handleCinemaStop);

        // --- Chat ---
        on('message', handleSendMessage);
        on('react', handleReact);

        // --- World styles: shared things to do, never playback ---
        on('room_play', handleRoomPlay);
    });
};

module.exports = { setupSocket };
