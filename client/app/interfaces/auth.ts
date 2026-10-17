export interface AuthUser {
    userId: string;
    username: string;
    token: string;
    isGuest: boolean;
    createdAt: number; // epoch ms
    // Present after a cache-repopulate from Postgres, but the freshly-cached
    // object from signup/login doesn't include these yet — treat as optional.
    avatarUrl?: string | null;
    bio?: string | null;
}

export interface SignupRequest {
    username: string;
    password: string;
}

export interface LoginRequest {
    username: string;
    password: string;
}

export type SignupResponse = AuthUser;
export type LoginResponse = AuthUser;
export type MeResponse = AuthUser;

export interface ApiErrorResponse {
    error: string;
}