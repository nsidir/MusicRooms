/** Web: offline downloads are a mobile-app feature (see downloads.native.ts). */
import type { DownloadedTrack } from '../systems/offline/library';

export const downloadsSupported = false;

export interface DownloadsState {
    tracks: DownloadedTrack[];
    saving: string[];
}

const EMPTY: DownloadsState = { tracks: [], saving: [] };

export const useDownloads = (): DownloadsState => EMPTY;

export const getDownloads = (): DownloadedTrack[] => [];

export const downloadTrack = async (_videoId: string, _title: string): Promise<void> => {
    throw new Error('Downloads are available in the mobile app');
};

export const deleteDownload = (_videoId: string) => { };
