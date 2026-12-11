/** Web: the offline library is a mobile-app feature (see playlists.native.ts). */
import type { OfflinePlaylist, PlaylistSong } from '../systems/offline/library';

export const playlistsSupported = false;

const NONE: OfflinePlaylist[] = [];

export const getPlaylists = (): OfflinePlaylist[] => NONE;
export const usePlaylists = (): OfflinePlaylist[] => NONE;
export const createPlaylist = (_name: string): OfflinePlaylist => {
    throw new Error('Playlists on the phone are available in the mobile app');
};
export const deletePlaylist = (_id: string) => { };
export const renameOfflinePlaylist = (_id: string, _name: string) => { };
export const addToPlaylist = (_id: string, _song: PlaylistSong) => { };
export const removeFromPlaylist = (_id: string, _videoId: string) => { };
export const linkPlaylist = (_id: string, _linked: boolean) => { };
export const syncPlaylists = async (): Promise<void> => { };
