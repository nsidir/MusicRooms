/**
 * Musical keys and the Camelot wheel, for harmonic mixing.
 *
 * Camelot codes number the circle of fifths 1–12; "A" is minor, "B" is major.
 * Two keys mix cleanly when they share a code, are one step apart on the
 * same ring (8A ↔ 9A), or are relative major/minor (8A ↔ 8B).
 */

export interface CamelotKey {
    code: string;   // "8A"
    number: number; // 1..12
    letter: 'A' | 'B';
    name: string;   // "Am"
}

// Wheel order: index 0 = position 1
const MINOR = ['G#m', 'D#m', 'A#m', 'Fm', 'Cm', 'Gm', 'Dm', 'Am', 'Em', 'Bm', 'F#m', 'C#m'];
const MAJOR = ['B', 'F#', 'C#', 'G#', 'D#', 'A#', 'F', 'C', 'G', 'D', 'A', 'E'];

// Friendlier display names for the flat-side keys
const DISPLAY: Record<string, string> = {
    'G#m': 'Abm', 'D#m': 'Ebm', 'A#m': 'Bbm',
    'C#': 'Db', 'G#': 'Ab', 'D#': 'Eb', 'A#': 'Bb'
};

const FLAT_TO_SHARP: Record<string, string> = { Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#' };

/** All 24 keys in wheel order (1A, 1B, 2A, 2B, …). */
export const ALL_KEYS: CamelotKey[] = MINOR.flatMap((minor, i) => [
    { code: `${i + 1}A`, number: i + 1, letter: 'A' as const, name: DISPLAY[minor] || minor },
    { code: `${i + 1}B`, number: i + 1, letter: 'B' as const, name: DISPLAY[MAJOR[i]] || MAJOR[i] }
]);

/** Parse a key written as a note name ("F#m", "Bb", "Am") or a Camelot code ("8A"). */
export const toCamelot = (key: string | null | undefined): CamelotKey | null => {
    if (!key) return null;
    const k = key.trim();

    const code = k.match(/^(1[0-2]|[1-9])([AB])$/i);
    if (code) {
        return ALL_KEYS.find(c => c.code === `${Number(code[1])}${code[2].toUpperCase()}`) || null;
    }

    const note = k.match(/^([A-Ga-g])(#|b)?(m)?$/);
    if (!note) return null;
    let root = note[1].toUpperCase() + (note[2] || '');
    root = FLAT_TO_SHARP[root] || root;
    // Enharmonic edge cases with no sharp spelling in the tables
    if (root === 'E#') root = 'F';
    if (root === 'B#') root = 'C';
    if (root === 'Fb') root = 'E';
    if (root === 'Cb') root = 'B';

    const isMinor = !!note[3];
    const idx = (isMinor ? MINOR : MAJOR).indexOf(isMinor ? `${root}m` : root);
    if (idx < 0) return null;
    return ALL_KEYS[idx * 2 + (isMinor ? 0 : 1)];
};

/** "Am · 8A", or just the raw key if it can't be parsed. */
export const formatKey = (key: string | null | undefined): string | null => {
    if (!key) return null;
    const c = toCamelot(key);
    return c ? `${c.name} · ${c.code}` : key;
};

/** true / false when both keys are known, null when either is missing. */
export const keysCompatible = (a: string | null | undefined, b: string | null | undefined): boolean | null => {
    const ka = toCamelot(a);
    const kb = toCamelot(b);
    if (!ka || !kb) return null;
    if (ka.number === kb.number) return true; // same key or relative major/minor
    if (ka.letter !== kb.letter) return false;
    const diff = Math.abs(ka.number - kb.number);
    return diff === 1 || diff === 11; // neighbours on the wheel (12 ↔ 1 wraps)
};

/** Key `semitones` up (negative = down), same mode. Each semitone is 7 steps round the wheel. */
export const shiftKey = (key: string | null | undefined, semitones: number): string | null => {
    const k = toCamelot(key);
    if (!k) return key ?? null;
    if (!semitones) return k.code;
    const n = ((((k.number - 1 + 7 * Math.round(semitones)) % 12) + 12) % 12) + 1;
    return `${n}${k.letter}`;
};
