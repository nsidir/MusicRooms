require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const { setupSocket } = require('./socket');
const redis = require('./redisClient');

const app = express();
app.use(cors());
app.use(express.json());

const authController = require('./controllers/authController');

app.post('/signup', authController.signup);
app.post('/login', authController.login);
app.get('/me', authController.me);

const server = http.createServer(app);

const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

setupSocket(io);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});
