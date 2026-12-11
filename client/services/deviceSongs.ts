/** Web: no access to the device's music files (see deviceSongs.native.ts). */
import type { DownloadedTrack } from '../systems/offline/library';

export const deviceSongsSupported = false;

export interface DeviceSongsState {
    songs: DownloadedTrack[];
    scanning: boolean;
    denied: boolean;
    scanned: boolean;
}

const NONE: DeviceSongsState = { songs: [], scanning: false, denied: false, scanned: false };

export const scanDeviceSongs = async (): Promise<void> => { };
export const getDeviceSongs = (): DownloadedTrack[] => [];
export const useDeviceSongs = (): DeviceSongsState => NONE;
