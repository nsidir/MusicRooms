module.exports = {
    JWT_SECRET: process.env.JWT_SECRET || 'dev_secret_key_123',
    TOKEN_TTL: 3600 * 24 * 7 // 7 days
};
