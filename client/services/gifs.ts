import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_URL } from './api';
import { serverFetch } from './serverFetch';

/** A GIF as served by the server's KLIPY proxy (GET /api/gifs/...). */
export interface GifResult {
    slug: string;
    title: string;
    url: string;
    width: number;
    height: number;
    preview: string;
    previewWidth: number;
    previewHeight: number;
}

export interface GifPage {
    gifs: GifResult[];
    page: number;
    hasNext: boolean;
}

export interface GifCategory {
    name: string;
    query: string;
    preview: string;
}

export class GifsUnavailableError extends Error { }

const authHeaders = async (): Promise<Record<string, string>> => {
    const [userId, token] = await Promise.all([AsyncStorage.getItem('userId'), AsyncStorage.getItem('authToken')]);
    return userId && token ? { 'X-User-Id': userId, Authorization: `Bearer ${token}` } : {};
};

const get = async <T>(endpoint: string): Promise<T> => {
    const res = await serverFetch(`${API_URL}${endpoint}`, { headers: await authHeaders() });
    const data = await res.json().catch(() => ({}));
    if (res.status === 503) throw new GifsUnavailableError(data.error || 'GIFs are not available');
    if (!res.ok) throw new Error(data.error || 'Could not load GIFs');
    return data as T;
};

const locale = (): string | undefined => {
    try {
        const tag = Intl.DateTimeFormat().resolvedOptions().locale; // e.g. "en-US"
        const region = tag.split('-')[1];
        return region && /^[A-Za-z]{2}$/.test(region) ? region.toLowerCase() : undefined;
    } catch {
        return undefined;
    }
};

const qs = (params: Record<string, string | number | undefined>) =>
    Object.entries(params)
        .filter(([, v]) => v !== undefined && v !== '')
        .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
        .join('&');

export const gifs = {
    trending: (page = 1) => get<GifPage>(`/api/gifs/trending?${qs({ page, locale: locale() })}`),
    search: (q: string, page = 1) => get<GifPage>(`/api/gifs/search?${qs({ q, page, locale: locale() })}`),
    categories: async () => (await get<{ categories: GifCategory[] }>(`/api/gifs/categories?${qs({ locale: locale() })}`)).categories
};
