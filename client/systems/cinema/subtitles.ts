// Pure helpers for Cinema subtitles (unit-tested).

export interface SubtitleOption {
    id: string;
    lang: string; // OpenSubtitles / ISO 639-2 code, "und" when unknown
    language: string; // display name
    source: 'torrent' | 'opensubtitles';
    name: string | null;
    path: string; // answers WebVTT
}

const TIMESTAMP = /(?:(\d+):)?(\d{2}):(\d{2})\.(\d{3})/g;

const formatTimestamp = (seconds: number): string => {
    const ms = Math.max(0, Math.round(seconds * 1000));
    const h = Math.floor(ms / 3_600_000);
    const m = Math.floor((ms % 3_600_000) / 60_000);
    const s = Math.floor((ms % 60_000) / 1000);
    const pad = (n: number, w = 2) => String(n).padStart(w, '0');
    return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(ms % 1000, 3)}`;
};

/**
 * Shift every cue of a WebVTT document by `offset` seconds (positive = later).
 * Only timing lines are touched; times clamp at 0.
 */
export const shiftVtt = (vtt: string, offset: number): string => {
    if (!offset) return vtt;
    return vtt
        .split('\n')
        .map(line => (line.includes('-->')
            ? line.replace(TIMESTAMP, (_, h, m, s, ms) =>
                formatTimestamp(Number(h || 0) * 3600 + Number(m) * 60 + Number(s) + Number(ms) / 1000 + offset))
            : line))
        .join('\n');
};

/**
 * Subtitle options grouped by language for the picker: the preferred
 * language first, then languages with the most options, then by name.
 */
export const groupSubtitles = (options: SubtitleOption[], preferredLang: string | null) => {
    const groups = new Map<string, { lang: string; language: string; options: SubtitleOption[] }>();
    for (const o of options) {
        const g = groups.get(o.lang) ?? { lang: o.lang, language: o.language, options: [] };
        g.options.push(o);
        groups.set(o.lang, g);
    }
    return [...groups.values()].sort((a, b) =>
        Number(b.lang === preferredLang) - Number(a.lang === preferredLang)
        || Number(a.lang === 'und') - Number(b.lang === 'und')
        || b.options.length - a.options.length
        || a.language.localeCompare(b.language));
};

/** The option to load automatically: the best one in the viewer's language. */
export const autoPick = (options: SubtitleOption[], preferredLang: string | null): SubtitleOption | null =>
    (preferredLang && options.find(o => o.lang === preferredLang)) || null;
