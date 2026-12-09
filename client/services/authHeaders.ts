import AsyncStorage from '@react-native-async-storage/async-storage';

/** The stored session as request headers (see server middleware/auth.js); {} when signed out. */
export const authHeaders = async (): Promise<Record<string, string>> => {
    const [userId, token] = await Promise.all([AsyncStorage.getItem('userId'), AsyncStorage.getItem('authToken')]);
    return userId && token ? { 'X-User-Id': userId, Authorization: `Bearer ${token}` } : {};
};
