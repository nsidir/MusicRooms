/**
 * The shared AudioContext (web). Created lazily on first use and never during
 * static rendering. Native resolves context.native.ts instead.
 */

/** The context type the engine works with (react-native-audio-api mirrors it). */
export type EngineAudioContext = AudioContext;

/** Web plays through the engine only with DJ Mix on (see mode.ts); native prefers it always. */
export const PREFER_SERVER_AUDIO = false;

/** Decoded tracks kept in memory (decoded PCM is big: ~110 MB for 5 min of 48 kHz stereo). */
export const BUFFER_CACHE = { maxEntries: 5, maxSizeMB: 600 };

let shared: AudioContext | null = null;
const stateListeners = new Set<() => void>();

const ctor = (): typeof AudioContext | null => {
    if (typeof window === 'undefined') return null;
    const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    return w.AudioContext ?? w.webkitAudioContext ?? null;
};

/** True when this platform can run the audio engine (without creating a context). */
export const audioContextSupported = (): boolean => ctor() !== null;

/** The shared context, created on first call; null where unsupported. */
export const getAudioContext = (): EngineAudioContext | null => {
    if (shared) return shared;
    const Ctor = ctor();
    if (!Ctor) return null;
    try {
        shared = new Ctor({ latencyHint: 'playback' });
    } catch {
        try {
            shared = new Ctor();
        } catch {
            return null;
        }
    }
    shared.onstatechange = () => stateListeners.forEach(l => l());
    return shared;
};

/** Resume the context (call from a user gesture to satisfy autoplay rules). */
export const resumeAudioContext = async (): Promise<boolean> => {
    const ctx = getAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'running') return true;
    try {
        await ctx.resume();
    } catch {
        // blocked without a gesture
    }
    return (ctx.state as string) === 'running';
};

/** Notified when the context starts / suspends. */
export const onAudioContextStateChange = (listener: () => void): (() => void) => {
    stateListeners.add(listener);
    return () => { stateListeners.delete(listener); };
};
