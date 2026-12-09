const crypto = require('crypto');
const redis = require('../redisClient');

/*
 * KLIPY GIF API proxy (https://docs.klipy.com). The app key stays on the
 * server (KLIPY_API_KEY); clients get a compact, KLIPY-hosted result list.
 *
 *   GET  {BASE}/{key}/gifs/trending   ?page&per_page&customer_id&locale&content_filter&format_filter
 *   GET  {BASE}/{key}/gifs/search     ?q&…same
 *   GET  {BASE}/{key}/gifs/categories ?locale
 *   POST {BASE}/{key}/gifs/share/{slug}  { customer_id, q }   (analytics when a GIF is sent)
 *
 * customer_id is a salted hash of our user id: stable per user, no personal data.
 * A key in testing mode is limited to 100 requests / hour, so trending and
 * categories (identical for everyone) are cached briefly in Redis.
 */

const BASE = process.env.KLIPY_API_BASE || 'https://api.klipy.com/api/v1';
const TIMEOUT_MS = 8000;
const PER_PAGE = 24;
const CONTENT_FILTER = 'medium';
const SHARED_CACHE_TTL = 10 * 60; // trending / categories, seconds
const SEARCH_CACHE_TTL = 60 * 60;

const apiKey = () => (process.env.KLIPY_API_KEY || '').trim();
const isEnabled = () => !!apiKey();

class GifServiceError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

const customerId = (userId) =>
    crypto.createHash('sha256').update(`musicrooms-klipy:${userId || 'anonymous'}`).digest('hex').slice(0, 32);

const request = async (path, { method = 'GET', query = {}, body } = {}) => {
    if (!isEnabled()) throw new GifServiceError(503, 'GIFs are not configured');
    const url = new URL(`${BASE}/${encodeURIComponent(apiKey())}/${path}`);
    for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    }
    const res = await fetch(url, {
        method,
        headers: body ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json || json.result === false) {
        if (res.status === 429) throw new GifServiceError(429, 'GIF rate limit reached, try again later');
        throw new GifServiceError(502, 'GIF service unavailable');
    }
    return json;
};

/** Pick a rendition: preferred size first, then smaller / larger; webp, else gif. */
const pickFile = (file, sizes) => {
    for (const size of sizes) {
        const variants = file?.[size];
        const v = variants?.webp?.url ? variants.webp : variants?.gif;
        if (v?.url && v.width > 0 && v.height > 0) return { url: v.url, width: v.width, height: v.height };
    }
    return null;
};

/** KLIPY item → { slug, title, url (message), preview (picker grid), width, height }. */
const toGif = (item) => {
    if (!item || item.type === 'ad' || typeof item.slug !== 'string') return null;
    const full = pickFile(item.file, ['md', 'sm', 'hd', 'xs']);
    const preview = pickFile(item.file, ['sm', 'xs', 'md']);
    if (!full) return null;
    return {
        slug: item.slug,
        title: typeof item.title === 'string' ? item.title : '',
        url: full.url,
        width: full.width,
        height: full.height,
        preview: preview?.url || full.url,
        previewWidth: preview?.width || full.width,
        previewHeight: preview?.height || full.height
    };
};

const toPage = (json, page) => {
    const data = json?.data || {};
    const items = Array.isArray(data.data) ? data.data : [];
    return {
        gifs: items.map(toGif).filter(Boolean),
        page: data.current_page || page,
        hasNext: !!data.has_next
    };
};

const cached = async (cacheKey, ttl, load) => {
    try {
        const hit = await redis.get(cacheKey);
        if (hit) return JSON.parse(hit);
    } catch { /* cache is best-effort */ }
    const value = await load();
    redis.set(cacheKey, JSON.stringify(value), 'EX', ttl).catch(() => {});
    return value;
};

const cleanPage = (page) => {
    const n = Number.parseInt(page, 10);
    return Number.isFinite(n) && n >= 1 && n <= 50 ? n : 1;
};

const cleanLocale = (locale) => (typeof locale === 'string' && /^[a-z]{2}(?:[_-][A-Za-z]{2})?$/.test(locale) ? locale : undefined);

const common = (userId, locale) => ({
    per_page: PER_PAGE,
    customer_id: customerId(userId),
    locale: cleanLocale(locale),
    content_filter: CONTENT_FILTER,
    format_filter: 'gif,webp'
});

const trending = async ({ page, locale } = {}) => {
    const p = cleanPage(page);
    // Trending is the same for everyone: cache without customer_id
    return cached(`klipy:trending:${cleanLocale(locale) || '-'}:${p}`, SHARED_CACHE_TTL, async () =>
        toPage(await request('gifs/trending', { query: { ...common(null, locale), page: p } }), p));
};

const search = async ({ q, page, userId, locale } = {}) => {
    const query = typeof q === 'string' ? q.trim().slice(0, 100) : '';
    if (!query) throw new GifServiceError(400, 'Missing search query');
    const p = cleanPage(page);
    return cached(`klipy:search:${cleanLocale(locale) || '-'}:${p}:${query.toLowerCase()}`, SEARCH_CACHE_TTL, async () =>
        toPage(await request('gifs/search', { query: { ...common(userId, locale), q: query, page: p } }), p));
};

const categories = async ({ locale } = {}) =>
    cached(`klipy:categories:${cleanLocale(locale) || '-'}`, SHARED_CACHE_TTL, async () => {
        const json = await request('gifs/categories', { query: { locale: cleanLocale(locale) } });
        const list = Array.isArray(json?.data?.categories) ? json.data.categories : [];
        return {
            categories: list
                .filter(c => typeof c?.query === 'string' && typeof c?.preview_url === 'string')
                .map(c => ({ name: String(c.category || c.query), query: c.query, preview: c.preview_url }))
        };
    });

/** Tell KLIPY a GIF was sent (best-effort analytics; never throws). */
const registerShare = async ({ slug, q, userId }) => {
    if (!isEnabled() || typeof slug !== 'string' || !/^[\w-]{1,200}$/.test(slug)) return;
    try {
        await request(`gifs/share/${encodeURIComponent(slug)}`, {
            method: 'POST',
            body: { customer_id: customerId(userId), q: typeof q === 'string' ? q.slice(0, 100) : '' }
        });
    } catch (err) {
        console.warn('[GIF] share trigger failed:', err.message);
    }
};

module.exports = { isEnabled, trending, search, categories, registerShare, toGif, customerId, GifServiceError };
