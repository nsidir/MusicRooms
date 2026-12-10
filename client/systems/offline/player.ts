/** Web: offline playback is a mobile-app feature (see player.native.ts). */
import type { DownloadedTrack } from './library';
import type { OfflinePlayerState } from './player.native';

export type { OfflinePlayerState };

const IDLE: OfflinePlayerState = { track: null, playing: false, loading: false, position: 0, since: 0, duration: 0, error: null };

export const offlinePlaybackSupported = false;
export const offlinePosition = (_s?: OfflinePlayerState): number => 0;
export const playTrack = async (_track: DownloadedTrack) => { };
export const pause = () => { };
export const resume = async () => { };
export const toggle = () => { };
export const seek = async (_seconds: number) => { };
export const next = async () => { };
export const stop = () => { };
export const useOfflinePlayer = (): OfflinePlayerState => IDLE;
