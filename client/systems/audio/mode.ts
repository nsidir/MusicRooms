/**
 * When the room plays through the audio engine.
 *
 * Web: only while DJ Mix is on, the server can deliver track audio, and the
 * platform supports Web Audio. With DJ Mix off, playback is the plain YouTube
 * embeds.
 *
 * Native: decided by the room's content type (see nativePlaybackFor).
 */
import type { MixSettings } from '../mix/types';
import { audioContextSupported } from './context';

/** DJ Mix is on: a transition mode is selected, or custom transitions are queued and honored. */
export const isDjMixOn = (settings: MixSettings, queue: { transition?: unknown }[]): boolean =>
    settings.mode !== 'off' || (settings.mixEnabled && queue.some(item => !!item.transition));

/** Same as preview.ts's export (kept here so this module has no app-level imports). */
export const isAudioEngineSupported = (): boolean => audioContextSupported();

/**
 * How a phone plays a room's tracks:
 * - `server`: the server's audio through the audio engine, no video (the
 *   cover is shown). Until a track's audio has loaded, or if it can't be, the
 *   YouTube embed plays it behind the cover (see needsStandIn).
 * - `embed`: the YouTube embed (video and its own audio), no server audio.
 * - `hybrid`: the YouTube embed for the picture, muted, with the audio from
 *   the server. A track whose audio can't be loaded plays the embed's audio.
 */
export type NativePlayback = 'server' | 'embed' | 'hybrid';

/** Music rooms play server audio, YouTube rooms the embed, and rooms with both (and anything else) the hybrid. */
export const nativePlaybackFor = (content: string | undefined): NativePlayback =>
    content === 'music' ? 'server' : content === 'youtube' ? 'embed' : 'hybrid';

/**
 * Play the room through the audio engine (per track it still falls back to
 * YouTube when that track's audio can't be loaded). `audioAvailable` comes
 * from room_state; undefined counts as false. `nativePlayback` is null on web.
 */
export const shouldUseEngine = (
    settings: MixSettings,
    queue: { transition?: unknown }[],
    audioAvailable: boolean | undefined,
    supported: boolean = isAudioEngineSupported(),
    nativePlayback: NativePlayback | null = null
): boolean => {
    if (!audioAvailable || !supported) return false;
    if (nativePlayback === 'embed') return false;
    if (nativePlayback) return true;
    return isDjMixOn(settings, queue);
};

/**
 * The deck shows the cover instead of a YouTube player: a music room on a
 * phone whose server has the audio. A YouTube player is mounted only while it
 * stands in for that audio (see needsStandIn).
 */
export const playsServerAudio = (
    nativePlayback: NativePlayback | null,
    audioAvailable: boolean | undefined,
    supported: boolean = isAudioEngineSupported()
): boolean => nativePlayback === 'server' && !!audioAvailable && supported;

/**
 * Server-audio deck: mount the YouTube player behind the cover, so a song is
 * never silent while its audio loads. It also warms up for the next song when
 * that isn't loaded yet, and once mounted it stays until the engine has faded
 * in over it.
 */
export const needsStandIn = (deck: {
    mounted: boolean;
    role: 'current' | 'outgoing' | 'preload' | 'idle';
    /** The track's server audio is loaded. */
    loaded: boolean;
    /** The engine plays this deck. */
    engine: boolean;
    /** Level (0..1) of the player's audio around the handover to the engine. */
    level: number;
}): boolean => {
    if (deck.role === 'idle') return false;
    if (!deck.loaded && !deck.engine) return true;
    return deck.mounted && deck.role !== 'preload' && deck.level > 0;
};
