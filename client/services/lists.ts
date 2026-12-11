import { API_URL } from './api';
import { authHeaders } from './authHeaders';
import { serverFetch } from './serverFetch';

/** A song in a list. Room lists also carry a uid. */
export interface ListSong {
    uid?: string;
    videoId: string;
    title: string;
}

export interface SavedList {
    id: string;
    name: string;
    items: ListSong[];
    /** Shown on the owner's profile to everyone; private lists only to the owner. */
    isPublic: boolean;
    updatedAt: string;
}

const savedItems = (items: ListSong[]) => items.map(({ videoId, title }) => ({ videoId, title }));

const request = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    const res = await serverFetch(`${API_URL}${path}`, {
        ...init,
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()), ...(init.headers || {}) },
    });
    if (res.status === 204) return undefined as T;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
};

/** The signed-in user's saved lists (registered accounts only). */
export const fetchSavedLists = async (): Promise<SavedList[]> => (await request<{ lists: SavedList[] }>('/api/lists')).lists;

export const saveList = async (name: string, items: ListSong[], isPublic = false): Promise<SavedList> =>
    (await request<{ list: SavedList }>('/api/lists', {
        method: 'POST',
        body: JSON.stringify({ name, items: savedItems(items), isPublic }),
    })).list;

export const updateSavedList = async (
    id: string,
    changes: { name?: string; items?: ListSong[]; isPublic?: boolean },
): Promise<SavedList> =>
    (await request<{ list: SavedList }>(`/api/lists/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify({ ...changes, items: changes.items && savedItems(changes.items) }),
    })).list;

/** A user's lists as their profile shows them to the signed-in viewer (all for the owner, else public ones). */
export const fetchUserLists = async (userId: string): Promise<SavedList[]> =>
    (await request<{ lists: SavedList[] }>(`/api/users/${encodeURIComponent(userId)}/lists`)).lists;

export const deleteSavedList = (id: string): Promise<void> => request(`/api/lists/${encodeURIComponent(id)}`, { method: 'DELETE' });
