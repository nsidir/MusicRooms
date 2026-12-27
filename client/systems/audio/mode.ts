/**
 * When the room plays through the audio engine: only while DJ Mix is on, the
 * server can deliver track audio, and the platform supports Web Audio.
 * With DJ Mix off, playback is the plain YouTube embeds.
 */
import type { MixSettings } from '../mix/types';
import { audioContextSupported } from './context';

/** DJ Mix is on: a transition mode is selected, custom transitions are queued and honored, or one is playing. */
export const isDjMixOn = (settings: MixSettings, queue: { transition?: unknown }[], blending = false): boolean =>
    blending || settings.mode !== 'off' || (settings.mixEnabled && queue.some(item => !!item.transition));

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
    blending = false,
    supported: boolean = isAudioEngineSupported()
): boolean => isDjMixOn(settings, queue, blending) && !!audioAvailable && supported;
