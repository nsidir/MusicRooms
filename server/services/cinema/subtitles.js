// Subtitles for Cinema mode, served to players as WebVTT:
//
// - .srt / .vtt files that ship inside the torrent (matched to the video
//   being played, see torrentEngine.pickSubtitles)
// - a Stremio subtitles addon, OpenSubtitles v3 by default
//   (CINEMA_SUBTITLES_ADDON; set it to an empty string to turn it off)
//
// Players only ever fetch subtitles through the server: addon URLs are kept
// here by id, so the server never fetches a URL a client made up.

const stremio = require('./stremio');
const torrentEngine = require('./torrentEngine');

const SUBTITLES_ADDON = process.env.CINEMA_SUBTITLES_ADDON ?? 'https://opensubtitles-v3.strem.io';
const HTTP_TIMEOUT_MS = 15_000;
const MAX_BYTES = 4 << 20;
const MAX_PER_LANGUAGE = 8;
const LIST_TTL_MS = 60 * 60_000;

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested)
// ---------------------------------------------------------------------------

/** Subtitle files come in UTF-8 or, from older rips, a Windows code page. */
const decodeSubtitle = (buf) => {
    let text;
    try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
        text = new TextDecoder('windows-1252').decode(buf);
    }
    return text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
};

/** SubRip → WebVTT (VTT input passes through). */
const toVtt = (text) => {
    const body = String(text).replace(/^﻿/, '').replace(/\r\n?/g, '\n').trim();
    if (/^WEBVTT/.test(body)) return `${body}\n`;
    const cues = body
        // 00:01:02,345 → 00:01:02.345 (also tolerates single-digit hours / dot separators)
        .replace(/(\d{1,2}:\d{2}:\d{2})[,.](\d{1,3})/g, (_, hms, ms) => `${hms.padStart(8, '0')}.${ms.padEnd(3, '0')}`)
        // SubRip position hints ("X1:… Y2:…") aren't valid VTT cue settings
        .replace(/(-->\s*\d{2}:\d{2}:\d{2}\.\d{3}).*$/gm, '$1')
        // Runs of blank lines between cues
        .replace(/\n{3,}/g, '\n\n');
    return `WEBVTT\n\n${cues}\n`;
};

// OpenSubtitles uses ISO 639-2 codes plus a few of its own
const SPECIAL_LANGS = {
    pob: 'Portuguese (Brazil)',
    pom: 'Portuguese (Mozambique)',
    spn: 'Spanish (Spain)',
    spl: 'Spanish (Latin America)',
    ea: 'Spanish (Latin America)',
    ze: 'Chinese (bilingual)',
    zht: 'Chinese (traditional)',
    zhs: 'Chinese (simplified)',
};
const displayNames = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });

/** "eng" → "English"; unknown codes come back upper-cased. */
const languageName = (code) => {
    const c = String(code || '').toLowerCase();
    if (!c) return 'Unknown';
    if (SPECIAL_LANGS[c]) return SPECIAL_LANGS[c];
    try {
        return displayNames.of(c) || c.toUpperCase();
    } catch {
        return c.toUpperCase();
    }
};

// Names and codes found in subtitle file names ("Subs/2_English.srt", "movie.en.srt")
const NAME_LANGS = {
    english: 'eng', eng: 'eng', spanish: 'spa', spa: 'spa', espanol: 'spa', french: 'fre', fre: 'fre', fra: 'fre',
    german: 'ger', ger: 'ger', deu: 'ger', italian: 'ita', ita: 'ita', portuguese: 'por', por: 'por',
    brazilian: 'pob', greek: 'gre', gre: 'gre', ell: 'gre', russian: 'rus', rus: 'rus', turkish: 'tur', tur: 'tur',
    dutch: 'dut', dut: 'dut', nld: 'dut', polish: 'pol', pol: 'pol', arabic: 'ara', ara: 'ara', chinese: 'chi',
    chi: 'chi', zho: 'chi', japanese: 'jpn', jpn: 'jpn', korean: 'kor', kor: 'kor', swedish: 'swe', swe: 'swe',
    danish: 'dan', dan: 'dan', norwegian: 'nor', nor: 'nor', finnish: 'fin', fin: 'fin', hebrew: 'heb', heb: 'heb',
    czech: 'cze', cze: 'cze', ces: 'cze', hungarian: 'hun', hun: 'hun', romanian: 'rum', rum: 'rum', ron: 'rum',
    ukrainian: 'ukr', ukr: 'ukr', vietnamese: 'vie', vie: 'vie', indonesian: 'ind', ind: 'ind', thai: 'tha',
    tha: 'tha', bulgarian: 'bul', bul: 'bul', croatian: 'hrv', hrv: 'hrv', serbian: 'scc', srp: 'scc',
    persian: 'per', farsi: 'per', per: 'per', hindi: 'hin', hin: 'hin', malay: 'may', may: 'may',
};
const SHORT_LANGS = {
    en: 'eng', es: 'spa', fr: 'fre', de: 'ger', it: 'ita', pt: 'por', el: 'gre', ru: 'rus', tr: 'tur', nl: 'dut',
    pl: 'pol', ar: 'ara', zh: 'chi', ja: 'jpn', ko: 'kor', sv: 'swe', da: 'dan', no: 'nor', fi: 'fin', he: 'heb',
    cs: 'cze', hu: 'hun', ro: 'rum', uk: 'ukr', vi: 'vie', id: 'ind', th: 'tha', bg: 'bul', hr: 'hrv', sr: 'scc',
};

/** Language code guessed from a subtitle file name, or null. */
const languageFromFilename = (name) => {
    const base = String(name).split('/').pop().replace(/\.[^.]+$/, '').toLowerCase();
    const tokens = base.split(/[^a-z]+/).filter(Boolean);
    for (const t of tokens.slice().reverse()) {
        if (NAME_LANGS[t] && (t.length > 3 || tokens.length > 1)) return NAME_LANGS[t];
    }
    // Two-letter codes only as the last dotted part ("movie.en.srt"): elsewhere they are words
    const last = base.split('.').pop();
    return SHORT_LANGS[last] ?? null;
};

const releaseTokens = (s) => new Set(String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 1));

/** How alike two release names are (0..1, Jaccard over their tokens). */
const releaseSimilarity = (a, b) => {
    const ta = releaseTokens(a);
    const tb = releaseTokens(b);
    if (!ta.size || !tb.size) return 0;
    let shared = 0;
    for (const t of ta) if (tb.has(t)) shared += 1;
    return shared / (ta.size + tb.size - shared);
};

/**
 * Addon subtitles, best match to the playing file first within each
 * language, at most MAX_PER_LANGUAGE per language.
 */
const rankAddonSubtitles = (subs, fileName) => {
    const scored = subs
        .filter((s) => s && s.id != null && typeof s.url === 'string' && /^https:\/\//.test(s.url))
        .map((s, order) => ({
            s,
            order,
            score: releaseSimilarity(s.movieReleaseName || s.subtitleFileName, fileName),
        }))
        .sort((a, b) => b.score - a.score || a.order - b.order);
    const perLang = new Map();
    const out = [];
    for (const { s } of scored) {
        const lang = String(s.lang || 'und').toLowerCase();
        const n = perLang.get(lang) ?? 0;
        if (n >= MAX_PER_LANGUAGE) continue;
        perLang.set(lang, n + 1);
        out.push(s);
    }
    return out;
};

// ---------------------------------------------------------------------------
// Addon subtitles
// ---------------------------------------------------------------------------

/** id → addon URL, for every addon subtitle handed to a client (bounded). */
const addonUrls = new Map();
const MAX_ADDON_URLS = 20_000;
const rememberUrl = (id, url) => {
    addonUrls.delete(id);
    addonUrls.set(id, url);
    if (addonUrls.size > MAX_ADDON_URLS) addonUrls.delete(addonUrls.keys().next().value);
};

/** Stremio video id → { at, subs } */
const listCache = new Map();

const addonSubtitles = async ({ type, imdbId, season, episode }) => {
    if (!SUBTITLES_ADDON || !/^tt\d{5,10}$/.test(imdbId || '')) return [];
    const id = type === 'series' && season > 0 && episode > 0 ? `${imdbId}:${season}:${episode}` : imdbId;
    const key = `${type}/${id}`;
    const hit = listCache.get(key);
    if (hit && Date.now() - hit.at < LIST_TTL_MS) return hit.subs;

    const url = `${stremio.normalizeBaseURL(SUBTITLES_ADDON)}/subtitles/${stremio.pathEscape(type)}/${stremio.pathEscape(id)}.json`;
    const data = await stremio.getJSON(url);
    const subs = Array.isArray(data?.subtitles) ? data.subtitles : [];
    listCache.set(key, { at: Date.now(), subs });
    if (listCache.size > 500) listCache.delete(listCache.keys().next().value);
    return subs;
};

const fetchText = async (url) => {
    const res = await fetch(url, {
        headers: { 'User-Agent': stremio.USER_AGENT },
        signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    });
    if (!res.ok || !res.body) {
        await res.body?.cancel().catch(() => {});
        throw new Error(`HTTP ${res.status} fetching subtitle`);
    }
    const chunks = [];
    let total = 0;
    for await (const chunk of res.body) {
        total += chunk.byteLength;
        if (total > MAX_BYTES) throw new Error('subtitle file is too large');
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
};

/** Converted subtitles, by path (bounded). */
const vttCache = new Map();
const cachedVtt = async (key, load) => {
    if (vttCache.has(key)) return vttCache.get(key);
    const buf = await load();
    if (!buf) return null;
    const vtt = toVtt(decodeSubtitle(buf));
    vttCache.set(key, vtt);
    if (vttCache.size > 200) vttCache.delete(vttCache.keys().next().value);
    return vtt;
};

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

/**
 * Subtitles for the playing file: the torrent's own first, then the addon's.
 * Each entry has a `path` (under /api/cinema) that answers WebVTT.
 */
const list = async ({ type, imdbId, season = 0, episode = 0, infoHash, fileIdx, fileName }) => {
    const fromTorrent = torrentEngine.subtitleFiles(infoHash, fileIdx, season, episode).map((f) => {
        const lang = languageFromFilename(f.name);
        return {
            id: `t-${f.idx}`,
            lang: lang ?? 'und',
            language: lang ? languageName(lang) : 'Unknown language',
            source: 'torrent',
            name: f.name.split('/').pop(),
            path: `/api/cinema/subtitle/torrent/${String(infoHash).toLowerCase()}/${f.idx}`,
        };
    });

    let fromAddon = [];
    try {
        fromAddon = rankAddonSubtitles(await addonSubtitles({ type, imdbId, season, episode }), fileName).map((s) => {
            const id = String(s.id);
            rememberUrl(id, s.url);
            const lang = String(s.lang || 'und').toLowerCase();
            return {
                id: `os-${id}`,
                lang,
                language: languageName(lang),
                source: 'opensubtitles',
                name: s.movieReleaseName || s.subtitleFileName || null,
                path: `/api/cinema/subtitle/os/${encodeURIComponent(id)}`,
            };
        });
    } catch (err) {
        console.error('[Cinema] subtitles addon:', err.message);
    }

    return [...fromTorrent, ...fromAddon];
};

/** WebVTT for an addon subtitle listed earlier; null = unknown id. */
const addonVtt = (id) => {
    const url = addonUrls.get(String(id));
    if (!url) return Promise.resolve(null);
    return cachedVtt(`os/${id}`, () => fetchText(url));
};

/** WebVTT for a subtitle file inside a torrent; null = no such file. */
const torrentVtt = (infoHash, idx, magnetFor) =>
    cachedVtt(`t/${String(infoHash).toLowerCase()}/${idx}`, () => torrentEngine.readSubtitle(infoHash, idx, { magnetFor }));

module.exports = {
    decodeSubtitle,
    toVtt,
    languageName,
    languageFromFilename,
    releaseSimilarity,
    rankAddonSubtitles,
    list,
    addonVtt,
    torrentVtt,
};
