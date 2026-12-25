/** Web: offline playback is a mobile-app feature (see player.native.ts). */
import type { PlaylistSong } from './library';
import type { OfflinePlayerState, OfflineProgress } from './player.native';

export type { OfflinePlayerState, OfflineProgress };

const IDLE: OfflinePlayerState = { queue: [], index: -1, playlistId: null, playing: false, loading: false, error: null };
const NO_PROGRESS: OfflineProgress = { position: 0, duration: 0 };

export const offlinePlaybackSupported = false;
export const currentSong = (_s?: OfflinePlayerState): PlaylistSong | null => null;
export const playQueue = async (_queue: PlaylistSong[], _index: number, _playlistId: string | null = null) => { };
export const pause = () => { };
export const resume = () => { };
export const toggle = () => { };
export const seek = (_seconds: number) => { };
export const next = async () => { };
export const previous = async () => { };
export const stop = () => { };
export const useOfflinePlayer = (): OfflinePlayerState => IDLE;
export const useOfflineProgress = (): OfflineProgress => NO_PROGRESS;
