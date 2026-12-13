import type { RoomVideoState } from '../sync/SyncManager';

/** Web: the browser decides about background tabs; nothing to do. */
export const useBackgroundAudio = (_video: RoomVideoState | null, _engine: boolean, _roomId: string, _isDJ: boolean) => { };
