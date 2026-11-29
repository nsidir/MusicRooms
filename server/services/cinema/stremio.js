// Stremio addon protocol client (manifest / catalog / meta / stream) plus
// helpers for torrent streams returned by addons like torrentio.
// Protocol: https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/protocol.md

const HTTP_TIMEOUT_MS = 15_000;
const MAX_BODY_BYTES = 10 << 20;
// Some addons (e.g. torrentio) sit behind Cloudflare, which rejects
// non-browser User-Agents with HTTP 403.
const USER_AGENT =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const errMsg = (err) => (err instanceof Error ? err.message : String(err));

const normalizeBaseURL = (rawURL) => {
    let url = String(rawURL).replace(/\/+$/, '');
    if (url.endsWith('/manifest.json')) url = url.slice(0, -'/manifest.json'.length);
    return url;
};

/**
 * Like Go's url.PathEscape: unlike encodeURIComponent it leaves $&+,:;=@ alone.
 * Matters for series ids like "tt0944947:1:2".
 */
const pathEscape = (s) =>
    encodeURIComponent(s)
        .replace(/%(24|26|2B|2C|3A|3B|3D|40)/gi, (m) => decodeURIComponent(m))
        .replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

const getJSON = async (url, signal) => {
    const timeout = AbortSignal.timeout(HTTP_TIMEOUT_MS);
    const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (res.status !== 200) {
        await res.body?.cancel().catch(() => {});
        throw new Error(`HTTP ${res.status} from ${url}`);
    }
    if (!res.body) throw new Error(`empty body from ${url}`);

    const chunks = [];
    let total = 0;
    for await (const chunk of res.body) {
        total += chunk.byteLength;
        if (total > MAX_BODY_BYTES) throw new Error(`response from ${url} exceeds ${MAX_BODY_BYTES} bytes`);
        chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
};

const wrap = async (what, promise) => {
    try {
        return await promise;
    } catch (err) {
        throw new Error(`${what}: ${errMsg(err)}`, { cause: err });
    }
};

const fetchManifest = (baseURL, signal) =>
    wrap('fetch manifest', getJSON(`${normalizeBaseURL(baseURL)}/manifest.json`, signal));

const fetchCatalog = (baseURL, type, catalogId, signal) =>
    wrap('fetch catalog', getJSON(`${normalizeBaseURL(baseURL)}/catalog/${pathEscape(type)}/${pathEscape(catalogId)}.json`, signal));

const searchCatalog = (baseURL, type, catalogId, query, signal) =>
    wrap('search catalog', getJSON(
        `${normalizeBaseURL(baseURL)}/catalog/${pathEscape(type)}/${pathEscape(catalogId)}/search=${pathEscape(query)}.json`,
        signal
    ));

const fetchMeta = (baseURL, type, id, signal) =>
    wrap('fetch meta', getJSON(`${normalizeBaseURL(baseURL)}/meta/${pathEscape(type)}/${pathEscape(id)}.json`, signal));

const fetchStreams = (baseURL, type, id, signal) =>
    wrap('fetch streams', getJSON(`${normalizeBaseURL(baseURL)}/stream/${pathEscape(type)}/${pathEscape(id)}.json`, signal));

/**
 * Magnet URI for a torrent stream (torrentio style: infoHash + "tracker:"
 * sources). null for non-torrent streams.
 */
const magnetFromStream = (s) => {
    if (!s?.infoHash) return null;
    const params = [`xt=urn:btih:${String(s.infoHash).toLowerCase()}`];
    const name = s.behaviorHints?.filename ?? s.title?.split('\n')[0];
    if (name) params.push(`dn=${encodeURIComponent(name)}`);
    for (const src of s.sources ?? []) {
        if (typeof src === 'string' && src.startsWith('tracker:')) {
            params.push(`tr=${encodeURIComponent(src.slice('tracker:'.length))}`);
        }
    }
    return `magnet:?${params.join('&')}`;
};

module.exports = {
    USER_AGENT,
    normalizeBaseURL,
    pathEscape,
    getJSON,
    fetchManifest,
    fetchCatalog,
    searchCatalog,
    fetchMeta,
    fetchStreams,
    magnetFromStream,
};
