/*
 * Spotify playlists and albums as YouTube videos. The song names come from
 * Spotify's public embed page (no account or API key; it lists the first 100
 * songs), and each one is looked up on YouTube Music. Nothing plays from Spotify.
 */
const { searchSongs } = require('./searchService');

const MAX_SONGS = 100;
const PAGE_TIMEOUT_MS = 8000;
/** Songs looked up at the same time. */
const WORKERS = 6;
/** A version this much longer or shorter (s) is another recording: live, extended, sped up. */
const MAX_DRIFT = 10;
/** Under another name, the same recording is this close (s) and shares this much of the title's words. */
const SAME_DRIFT = 2;
const SHARED_WORDS = 0.6;
const CANDIDATES = 5;

/** `spotify:playlist:<id>` or `spotify:album:<id>` → its parts, else null. */
const parseUri = (uri) => {
    const m = /^spotify:(playlist|album):([A-Za-z0-9]{22})$/.exec(uri);
    return m && { type: m[1], id: m[2] };
};

/** The songs named in an embed page: [{ title, artist, seconds }]. */
const songsFromEmbed = (html) => {
    const m = /<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s.exec(html);
    const tracks = m && JSON.parse(m[1])?.props?.pageProps?.state?.data?.entity?.trackList;
    if (!Array.isArray(tracks)) return null;
    return tracks
        .filter(t => t?.entityType === 'track' && typeof t.title === 'string' && t.title)
        .slice(0, MAX_SONGS)
        .map(t => ({ title: t.title, artist: String(t.subtitle || '').replace(/\u00a0/g, ' '), seconds: Number(t.duration) / 1000 }));
};

const plain = (text) => text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, '');
/** A title without "(feat. …)", "[Remastered]" or " - 2011 Remaster". */
const trimTitle = (title) => title.replace(/\(.*?\)|\[.*?\]|\s-\s.*$/g, '').trim() || title;
const bare = (title) => plain(trimTitle(title)) || plain(title);

const words = (title) => new Set(title.split(/[^\p{L}\p{M}\p{N}]+/u).map(plain).filter(Boolean));

const sameTitle = (song, r) => bare(r.name || '') === bare(song.title) && Math.abs(r.duration - song.seconds) <= MAX_DRIFT;
/** Classical pieces above all are named differently in each place: "Bach: Air" and "Suite No. 3: II. Air". */
const sameRecording = (song, r) => {
    const performer = plain(r.artist?.name || '');
    if (!performer || !plain(song.artist).includes(performer) || Math.abs(r.duration - song.seconds) > SAME_DRIFT) return false;
    const mine = words(song.title);
    const theirs = words(r.name || '');
    return [...mine].filter(w => theirs.has(w)).length >= SHARED_WORDS * Math.min(mine.size, theirs.size);
};

/** The search results that are this song, best first. */
const matches = (song, results) => [
    ...results.filter(r => sameTitle(song, r)),
    ...results.filter(r => !sameTitle(song, r) && sameRecording(song, r)),
].slice(0, CANDIDATES);

/** The song's video, or null. Long lists of guests can confuse the search: the second try has the first artist only. */
const findVideo = async (song, canPlay) => {
    const queries = new Set([`${song.artist} ${song.title}`, `${song.artist.split(', ')[0]} ${trimTitle(song.title)}`]);
    for (const query of queries) {
        for (const match of matches(song, await searchSongs(query))) {
            if (await canPlay(match.videoId)) return match.videoId;
        }
    }
    return null;
};

/**
 * Songs of a Spotify playlist or album: { songs: [{ videoId, title }], missing },
 * in the playlist's order; `missing` counts those without a match. Null when the
 * page can't be read. `canPlay(videoId)` says whether the room could play a video;
 * `onFound(count)` is called once the songs are known, before the search.
 */
const fetchSpotifySongs = async (uri, { canPlay, onFound }) => {
    const link = parseUri(uri);
    if (!link) return null;
    let wanted;
    try {
        const res = await fetch(`https://open.spotify.com/embed/${link.type}/${link.id}`, { signal: AbortSignal.timeout(PAGE_TIMEOUT_MS) });
        wanted = res.ok ? songsFromEmbed(await res.text()) : null;
    } catch {
        return null;
    }
    if (!wanted?.length) return null;
    onFound?.(wanted.length);

    const found = Array(wanted.length).fill(null);
    let next = 0;
    await Promise.all(Array.from({ length: WORKERS }, async () => {
        while (next < wanted.length) {
            const i = next++;
            try {
                const videoId = await findVideo(wanted[i], canPlay);
                if (videoId) found[i] = { videoId, title: `${wanted[i].artist} - ${wanted[i].title}` };
            } catch {
                // One failed search leaves out one song, not the playlist
            }
        }
    }));
    const songs = found.filter(Boolean);
    return { songs, missing: wanted.length - songs.length };
};

module.exports = { parseUri, songsFromEmbed, matches, fetchSpotifySongs };
