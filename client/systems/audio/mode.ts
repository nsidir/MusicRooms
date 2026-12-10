/**
 * When the room plays through the audio engine: the server can deliver track
 * audio, the platform supports Web Audio, and either DJ Mix is on or the
 * platform prefers server audio for every track (native). Otherwise playback
 * is the plain YouTube embeds.
 */
import type { MixSettings } from '../mix/types';
import { audioContextSupported, PREFER_SERVER_AUDIO } from './context';

/** DJ Mix is on: a transition mode is selected, or custom transitions are queued and honored. */
export const isDjMixOn = (settings: MixSettings, queue: { transition?: unknown }[]): boolean =>
    settings.mode !== 'off' || (settings.mixEnabled && queue.some(item => !!item.transition));

/** Same as preview.ts's export (kept here so this module has no app-level imports). */
export const isAudioEngineSupported = (): boolean => audioContextSupported();

/**
 * Play the room through the audio engine (per track it still falls back to
 * YouTube when that track's audio can't be loaded). `audioAvailable` comes
 * from room_state; undefined counts as false.
 */
export const shouldUseEngine = (
    settings: MixSettings,
    queue: { transition?: unknown }[],
    audioAvailable: boolean | undefined,
    supported: boolean = isAudioEngineSupported(),
    preferServerAudio: boolean = PREFER_SERVER_AUDIO
): boolean => (preferServerAudio || isDjMixOn(settings, queue)) && !!audioAvailable && supported;

/**
 * Every music track plays from the server's audio (native, when the server has
 * it): the stage shows the cover instead of a YouTube player, which only
 * stands in for a track whose audio failed to load.
 */
export const playsServerAudio = (
    audioAvailable: boolean | undefined,
    supported: boolean = isAudioEngineSupported(),
    preferServerAudio: boolean = PREFER_SERVER_AUDIO
): boolean => preferServerAudio && !!audioAvailable && supported;
