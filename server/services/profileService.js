const { PALETTES, sanitizeImageUrl } = require('./roomSettings');

/*
 * Profile customization: { bio, avatarUrl, bannerUrl, palette }.
 * Images are uploads (/api/uploads/…) or https URLs; palette is a room palette id.
 */

const MAX_BIO_LENGTH = 300;

/**
 * The fields of an untrusted profile update, as user columns. Missing fields
 * are left out; '' or null clears bio and images.
 * Returns { data } or { error }.
 */
const sanitizeProfileUpdate = (input) => {
    const src = input && typeof input === 'object' ? input : {};
    const data = {};

    if (src.bio !== undefined) {
        if (src.bio !== null && typeof src.bio !== 'string') return { error: 'Bio must be text' };
        const bio = (src.bio || '').trim();
        if (bio.length > MAX_BIO_LENGTH) return { error: `Bio can be up to ${MAX_BIO_LENGTH} characters` };
        data.bio = bio || null;
    }

    for (const [field, column] of [['avatarUrl', 'avatarUrl'], ['bannerUrl', 'bannerUrl']]) {
        if (src[field] === undefined) continue;
        if (src[field] === null || src[field] === '') {
            data[column] = null;
            continue;
        }
        const url = sanitizeImageUrl(src[field]);
        if (!url) return { error: 'Images must be uploaded or an https link' };
        data[column] = url;
    }

    if (src.palette !== undefined) {
        if (!PALETTES.includes(src.palette)) return { error: 'Unknown colour palette' };
        data.profilePalette = src.palette;
    }

    return { data };
};

module.exports = { MAX_BIO_LENGTH, sanitizeProfileUpdate };
