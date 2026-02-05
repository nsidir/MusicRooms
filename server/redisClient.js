const Redis = require('ioredis');
const RedisMock = require('ioredis-mock');

const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';

let redis;

if (process.env.NODE_ENV === 'production') {
    redis = new Redis(redisUrl);
} else {
    console.log('Use Mock Redis for development');
    redis = new RedisMock();
}

redis.on('connect', () => {
    console.log('Connected to Redis (or Mock)');
});

redis.on('error', (err) => {
    console.error('Redis Error:', err);
});

module.exports = redis;
