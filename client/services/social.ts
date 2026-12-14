import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_URL } from './api';
import { imageSource } from './uploads';
import { serverFetch } from './serverFetch';
import type {
    GetProfileResponse,
    ListOwnedRoomsResponse,
    ListUsersResponse,
    OwnedRoom,
    Profile,
    UpdateProfileRequest,
    UserSummary,
} from '../app/interfaces/user';

// Same userId/token pair the socket authenticates with (guests included)
const authHeaders = async (): Promise<Record<string, string>> => {
    const [userId, token] = await Promise.all([
        AsyncStorage.getItem('userId'),
        AsyncStorage.getItem('authToken'),
    ]);
    return userId && token ? { 'X-User-Id': userId, Authorization: `Bearer ${token}` } : {};
};

const request = async <T>(method: string, endpoint: string, body?: unknown): Promise<T> => {
    const headers = await authHeaders();
    const res = await serverFetch(`${API_URL}${endpoint}`, body === undefined
        ? { method, headers }
        : { method, headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data as T;
};

export const getStoredUserId = () => AsyncStorage.getItem('userId');

export const avatarFor = (user: { username: string; avatarUrl?: string | null }) =>
    imageSource(user.avatarUrl) || `https://i.pravatar.cc/160?u=${encodeURIComponent(user.username)}`;

export const social = {
    getProfileByUsername: async (username: string): Promise<Profile> =>
        (await request<GetProfileResponse>('GET', `/api/users/username/${encodeURIComponent(username)}`)).user,

    getProfileById: async (userId: string): Promise<Profile> =>
        (await request<GetProfileResponse>('GET', `/api/users/${encodeURIComponent(userId)}`)).user,

    getFollowers: async (userId: string): Promise<UserSummary[]> =>
        (await request<ListUsersResponse>('GET', `/api/users/${encodeURIComponent(userId)}/followers`)).users,

    getFollowing: async (userId: string): Promise<UserSummary[]> =>
        (await request<ListUsersResponse>('GET', `/api/users/${encodeURIComponent(userId)}/following`)).users,

    getOwnedRooms: async (userId: string): Promise<OwnedRoom[]> =>
        (await request<ListOwnedRoomsResponse>('GET', `/api/users/${encodeURIComponent(userId)}/rooms`)).rooms,

    // Both return the target's refreshed profile (counts + isFollowing)
    follow: async (userId: string): Promise<Profile> =>
        (await request<GetProfileResponse>('POST', `/api/users/${encodeURIComponent(userId)}/follow`)).user,

    unfollow: async (userId: string): Promise<Profile> =>
        (await request<GetProfileResponse>('DELETE', `/api/users/${encodeURIComponent(userId)}/follow`)).user,

    /** The signed-in user's bio, images and colours; returns the refreshed profile. */
    updateProfile: async (changes: UpdateProfileRequest): Promise<Profile> =>
        (await request<GetProfileResponse>('PUT', '/api/me/profile', changes)).user,
};
