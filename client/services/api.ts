import { SERVER_URL } from './socket';
import { serverFetch } from './serverFetch';

export const API_URL = SERVER_URL;

export const api = {
    async post(endpoint: string, body: any) {
        const response = await serverFetch(`${API_URL}${endpoint}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(body),
        });

        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.error || 'API Request Failed');
        }
        return data;
    },

    async get(endpoint: string, token: string, userId: string) {
        const connector = endpoint.includes('?') ? '&' : '?';
        const response = await serverFetch(`${API_URL}${endpoint}${connector}userId=${userId}&token=${token}`, {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json',
            }
        });

        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.error || 'API Request Failed');
        }
        return data;
    }
};
