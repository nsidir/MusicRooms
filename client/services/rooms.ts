import { API_URL } from './api';
import { serverFetch } from './serverFetch';

/** The private room an invite code opens. */
export const lookupInviteCode = async (code: string): Promise<{ roomId: string; name: string; code: string }> => {
    const res = await serverFetch(`${API_URL}/api/rooms/code/${encodeURIComponent(code.trim())}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'No room with that code');
    return data;
};

/** The AsyncStorage key a room's invite code is remembered under (so a revisit needs no code). */
export const roomCodeKey = (roomId: string) => `roomCode:${roomId}`;
