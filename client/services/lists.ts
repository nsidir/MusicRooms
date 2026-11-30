import { API_URL } from './api';
import { authHeaders } from './authHeaders';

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
    updatedAt: string;
}

const request = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    const res = await fetch(`${API_URL}${path}`, {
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

export const saveList = async (name: string, items: ListSong[]): Promise<SavedList> =>
    (await request<{ list: SavedList }>('/api/lists', {
        method: 'POST',
        body: JSON.stringify({ name, items: items.map(({ videoId, title }) => ({ videoId, title })) }),
    })).list;

export const deleteSavedList = (id: string): Promise<void> => request(`/api/lists/${encodeURIComponent(id)}`, { method: 'DELETE' });
