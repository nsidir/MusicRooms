import Constants from 'expo-constants';
import { Platform } from 'react-native';

const getBaseUrl = () => {
    // For physical device testing, use your machine's LAN IP
    // REPLACE '192.168.1.196' with your actual PC IP address.
    return 'http://192.168.1.196:3000';
};

export const API_URL = getBaseUrl();

export const api = {
    async post(endpoint: string, body: any) {
        const response = await fetch(`${API_URL}${endpoint}`, {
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
        // Query param auth for now as per controller
        const connector = endpoint.includes('?') ? '&' : '?';
        const response = await fetch(`${API_URL}${endpoint}${connector}userId=${userId}&token=${token}`, {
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
