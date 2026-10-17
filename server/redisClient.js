const Redis = require('ioredis');
const RedisMock = require('ioredis-mock');

// rediss:// URLs (e.g. Upstash) enable TLS automatically
const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';

let redis;

// Default to real Redis.
// If you want to use Mock in dev explicitly, set USE_MOCK_REDIS=true
if (process.env.NODE_ENV === 'test' || process.env.USE_MOCK_REDIS === 'true') {
    console.log('Using Mock Redis');
    redis = new RedisMock();
} else {
    console.log('Using Real Redis (Enable persistence)');
    redis = new Redis(redisUrl);
}

redis.on('connect', () => {
    console.log('Connected to Redis (or Mock)');
});

redis.on('error', (err) => {
    console.error('Redis Error:', err);
});

module.exports = redis;
