const { handleJoinRoom, handleLeaveRoom, handleDisconnect, handlePlayVideo, handleSendMessage, handleRequestDj, handleAddToQueue, handleVideoEnded } = require('./controllers/roomController');

const setupSocket = (io) => {
    io.on('connection', (socket) => {
        console.log(`User connected: ${socket.id}`);

        socket.on('join_room', (data) => handleJoinRoom(io, socket, data));
        socket.on('leave_room', (data) => handleLeaveRoom(io, socket, data));
        socket.on('play_video', (data) => handlePlayVideo(io, socket, data));
        socket.on('send_message', (data) => handleSendMessage(io, socket, data));
        socket.on('request_dj', (data) => handleRequestDj(io, socket, data));
        socket.on('add_to_queue', (data) => handleAddToQueue(io, socket, data));
        socket.on('video_ended', (data) => handleVideoEnded(io, socket, data));

        // Time Sync Endpoint (NTP-like)
        socket.on('sync_time', (data, callback) => {
            // Respond with server's current absolute time
            // Client calculates offset: serverTime - (clientSendTime + rtt/2)
            callback({ serverTime: Date.now() });
        });

        socket.on('disconnect', () => handleDisconnect(io, socket));
    });
};

module.exports = { setupSocket };
