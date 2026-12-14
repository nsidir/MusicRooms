/** The DJ's room transport (transport bar, media notification): the same events useSyncPlayer sends. */
import { socket } from '../../services/socket';
import { RoomVideoState, SyncManager } from './SyncManager';

export const pauseRoom = (roomId: string, video: RoomVideoState) =>
    socket.emit('pause_video', { roomId, position: SyncManager.getExpectedTime(video) });

export const resumeRoom = (roomId: string, video: RoomVideoState) =>
    socket.emit('resume_video', { roomId, position: video.position });
