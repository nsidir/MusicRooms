const redis = require('../redisClient');
const { v4: uuidv4 } = require('uuid');
const bcrypt = require('bcryptjs');
const userRepository = require('../repositories/userRepository');
const preferenceRepository = require('../repositories/preferenceRepository');

const GUEST_TTL = 3600 * 24 * 7; // guests (and their usernames) expire after 7 days
const USER_CACHE_TTL = 3600 * 24; // 24 hours for cached user profiles
const SOCKET_MAP_TTL = 3600 * 24;

const USERNAME_RE = /^[\w .-]{2,24}$/;

const validateUsername = (username) => {
    if (typeof username !== 'string' || !USERNAME_RE.test(username.trim())) {
        throw new Error('Username must be 2-24 characters (letters, numbers, spaces, . _ -)');
    }
    return username.trim();
};

/**
 * Cache helper: write user to Redis cache (both standard cache:user and legacy user: for compatibility)
 */
const cacheUser = async (user, ttl = USER_CACHE_TTL) => {
    try {
        const payload = JSON.stringify(user);
        await redis.set(`cache:user:${user.userId}`, payload, 'EX', ttl);
        await redis.set(`user:${user.userId}`, payload, 'EX', ttl);
        await redis.set(`cache:username:${user.username}`, user.userId, 'EX', ttl);
        await redis.set(`username:${user.username}`, user.userId, 'EX', ttl);
    } catch (err) {
        console.error('Failed to cache user in Redis:', err);
    }
};

/**
 * Invalidate Redis cache for a user
 */
const invalidateUserCache = async (userId, username) => {
    try {
        const keys = [`cache:user:${userId}`, `user:${userId}`];
        if (username) {
            keys.push(`cache:username:${username}`, `username:${username}`);
        }
        await redis.del(...keys);
    } catch (err) {
        console.error('Failed to invalidate user cache in Redis:', err);
    }
};

// Registered account: persistent source of truth in PostgreSQL, cached in Redis.
const registerUser = async (username, password) => {
    username = validateUsername(username);
    if (typeof password !== 'string' || password.length < 4) {
        throw new Error('Password must be at least 4 characters');
    }

    // Check Redis cache first, then PostgreSQL
    const cachedUserId = await redis.get(`cache:username:${username}`) || await redis.get(`username:${username}`);
    if (cachedUserId) {
        throw new Error('Username already taken');
    }

    const existingUser = await userRepository.findUserByUsername(username);
    if (existingUser) {
        // Populate cache for quick future rejections
        await redis.set(`cache:username:${username}`, existingUser.id, 'EX', USER_CACHE_TTL);
        throw new Error('Username already taken');
    }

    const userId = uuidv4();
    const token = uuidv4(); // Session token
    const passwordHash = await bcrypt.hash(password, 10);

    // Durable state in PostgreSQL
    const dbUser = await userRepository.createUser({
        id: userId,
        username,
        passwordHash,
        token,
        isGuest: false,
    });

    // Initialize default preferences in PostgreSQL
    await preferenceRepository.upsertUserPreferences(userId, { theme: 'default' }).catch(() => {});

    const user = {
        userId: dbUser.id,
        username: dbUser.username,
        token: dbUser.token,
        passwordHash: dbUser.passwordHash,
        isGuest: false,
        createdAt: new Date(dbUser.createdAt).getTime(),
    };

    // Cache in Redis
    await cacheUser(user, USER_CACHE_TTL);

    const { passwordHash: _, ...safeUser } = user;
    return safeUser;
};

// Guest account: persisted in PostgreSQL with is_guest=true, cached with GUEST_TTL
const createGuest = async (username) => {
    username = validateUsername(username);

    // Check collision in Redis and PostgreSQL
    const cachedUserId = await redis.get(`cache:username:${username}`) || await redis.get(`username:${username}`);
    if (cachedUserId) {
        throw new Error('Username already taken');
    }

    const existingUser = await userRepository.findUserByUsername(username);
    if (existingUser) {
        throw new Error('Username already taken');
    }

    const userId = uuidv4();
    const token = uuidv4();

    // Persist guest in PostgreSQL so foreign keys (e.g. rooms owned by guest) remain valid
    const dbUser = await userRepository.createUser({
        id: userId,
        username,
        passwordHash: null,
        token,
        isGuest: true,
    });

    const user = {
        userId: dbUser.id,
        username: dbUser.username,
        token: dbUser.token,
        isGuest: true,
        createdAt: new Date(dbUser.createdAt).getTime(),
    };

    // Cache in Redis with GUEST_TTL
    await cacheUser(user, GUEST_TTL);

    return user;
};

const verifyUser = async (username, password) => {
    // 1. Find user by username (cache-aside)
    let userId = await redis.get(`cache:username:${username}`) || await redis.get(`username:${username}`);
    let user = null;

    if (userId) {
        user = await getUser(userId);
    }

    if (!user) {
        // Cache miss: query PostgreSQL
        const dbUser = await userRepository.findUserByUsername(username);
        if (!dbUser) return null;

        user = {
            userId: dbUser.id,
            username: dbUser.username,
            token: dbUser.token,
            passwordHash: dbUser.passwordHash,
            isGuest: dbUser.isGuest,
            createdAt: new Date(dbUser.createdAt).getTime(),
        };
        await cacheUser(user, USER_CACHE_TTL);
    }

    // Guests have no credentials — password login is registered accounts only
    if (user.isGuest || !user.passwordHash) return null;

    const match = await bcrypt.compare(password, user.passwordHash);
    if (!match) return null;

    // Ensure session token exists
    if (!user.token) {
        user.token = uuidv4();
        await userRepository.updateUser(user.userId, { token: user.token });
        await cacheUser(user, USER_CACHE_TTL);
    }

    const { passwordHash: _, ...safeUser } = user;
    return safeUser;
};

/**
 * Cache-aside lookup for user:
 * 1. Check Redis cache
 * 2. On miss, read PostgreSQL and repopulate Redis cache
 */
const getUser = async (userId) => {
    if (!userId) return null;

    // 1. Check Redis cache
    try {
        const cached = await redis.get(`cache:user:${userId}`) || await redis.get(`user:${userId}`);
        if (cached) {
            return JSON.parse(cached);
        }
    } catch (err) {
        console.error('Redis error during getUser, falling back to PostgreSQL:', err);
    }

    // 2. Cache miss -> PostgreSQL source of truth
    const dbUser = await userRepository.findUserById(userId);
    if (!dbUser) return null;

    const user = {
        userId: dbUser.id,
        username: dbUser.username,
        token: dbUser.token,
        passwordHash: dbUser.passwordHash,
        isGuest: dbUser.isGuest,
        avatarUrl: dbUser.avatarUrl,
        bio: dbUser.bio,
        createdAt: new Date(dbUser.createdAt).getTime(),
    };

    // 3. Repopulate Redis cache
    const ttl = user.isGuest ? GUEST_TTL : USER_CACHE_TTL;
    await cacheUser(user, ttl);

    return user;
};

const getAllUsers = async (req, res) => {
    try {
        const users = await userRepository.getAllUsers();
        const safeUsers = users.map(user => ({
            userId: user.id,
            username: user.username,
            isGuest: user.isGuest,
            avatarUrl: user.avatarUrl,
            bio: user.bio,
            createdAt: new Date(user.createdAt).getTime(),
        }));
        res.json({ users: safeUsers });
    } catch (error) {
        console.error('Error fetching users:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// Map socket <-> user for directed messaging (ephemeral runtime state in Redis)
const updateUserSocket = async (userId, socketId) => {
    const user = await getUser(userId);
    if (!user) return null;

    await redis.set(`socket:${socketId}`, userId, 'EX', SOCKET_MAP_TTL);
    await redis.set(`user_socket:${userId}`, socketId, 'EX', SOCKET_MAP_TTL);

    return user;
};

const getUserBySocket = async (socketId) => {
    const userId = await redis.get(`socket:${socketId}`);
    if (!userId) return null;
    return getUser(userId);
};

const getSocketIdByUser = async (userId) => {
    return await redis.get(`user_socket:${userId}`);
};

// GET /api/users/:id — public profile lookup
const getUserByIdHandler = async (req, res) => {
    try {
        const user = await getUser(req.params.id);
        if (!user) return res.status(404).json({ error: 'User not found' });

        const { passwordHash, token, ...safeUser } = user;
        res.json({ user: safeUser });
    } catch (error) {
        console.error('Error fetching user:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

// GET /api/users/username/:username — lookup by username
const getUserByUsernameHandler = async (req, res) => {
    try {
        const dbUser = await userRepository.findUserByUsername(req.params.username);
        if (!dbUser) return res.status(404).json({ error: 'User not found' });

        res.json({
            user: {
                userId: dbUser.id,
                username: dbUser.username,
                isGuest: dbUser.isGuest,
                avatarUrl: dbUser.avatarUrl,
                bio: dbUser.bio,
                createdAt: new Date(dbUser.createdAt).getTime(),
            }
        });
    } catch (error) {
        console.error('Error fetching user by username:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
};

module.exports = {
    registerUser,
    createGuest,
    verifyUser,
    getUser,
    updateUserSocket,
    getUserBySocket,
    getSocketIdByUser,
    invalidateUserCache,
    getAllUsers,
    getUserByIdHandler,
    getUserByUsernameHandler,
};
