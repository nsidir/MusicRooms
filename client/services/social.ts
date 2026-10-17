import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_URL } from './api';
import type {
    GetProfileResponse,
    ListOwnedRoomsResponse,
    ListUsersResponse,
    OwnedRoom,
    Profile,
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

const request = async <T>(method: string, endpoint: string): Promise<T> => {
    const res = await fetch(`${API_URL}${endpoint}`, { method, headers: await authHeaders() });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data as T;
};

export const getStoredUserId = () => AsyncStorage.getItem('userId');

export const avatarFor = (user: { username: string; avatarUrl?: string | null }) =>
    user.avatarUrl || `https://i.pravatar.cc/160?u=${encodeURIComponent(user.username)}`;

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
};
