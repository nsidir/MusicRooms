/**
 * The shared audio context on native: react-native-audio-api, which mirrors
 * the Web Audio subset the engine uses (CtxLike in graph.ts) and decodes the
 * server's m4a / AAC with the platform decoder. Created lazily on first use.
 */
import { AudioContext } from 'react-native-audio-api';

/** The engine is written against Web Audio types; the native context matches them structurally. */
export type EngineAudioContext = globalThis.AudioContext;

/**
 * Native plays every music track from the server's audio (when it has it),
 * not only with DJ Mix on: the YouTube embed brings ads and stalls on phones.
 */
export const PREFER_SERVER_AUDIO = true;

/** Decoded tracks kept in memory: the playing deck, the outgoing one, the next. */
export const BUFFER_CACHE = { maxEntries: 3, maxSizeMB: 300 };

let shared: AudioContext | null = null;
const stateListeners = new Set<() => void>();
// Background playback off and the app in the background: stay suspended
let held = false;

/** Keep the context suspended (true) until released (see background.native.ts). */
export const setAudioContextHeld = (next: boolean) => { held = next; };

export const audioContextSupported = (): boolean => true;

export const getAudioContext = (): EngineAudioContext | null => {
    if (shared) return shared as unknown as EngineAudioContext;
    try {
        shared = new AudioContext();
    } catch {
        return null;
    }
    shared.onstatechange = () => stateListeners.forEach(l => l());
    return shared as unknown as EngineAudioContext;
};

/** Start the context (no user gesture needed on native). */
export const resumeAudioContext = async (): Promise<boolean> => {
    const ctx = getAudioContext();
    if (!ctx || held) return false;
    if (ctx.state === 'running') return true;
    try {
        await ctx.resume();
    } catch {
        // the audio device is unavailable right now
    }
    return (ctx.state as string) === 'running';
};

export const onAudioContextStateChange = (listener: () => void): (() => void) => {
    stateListeners.add(listener);
    return () => { stateListeners.delete(listener); };
};
