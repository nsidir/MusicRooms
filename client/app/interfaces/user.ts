export interface User {
    userId: string;
    username: string;
    isGuest: boolean;
    avatarUrl: string | null;
    bio: string | null;
    createdAt: number; // epoch ms
}

export interface GetUserResponse {
    user: User;
}

export interface GetAllUsersResponse {
    users: User[];
}

export interface UpdateProfileRequest {
    bio?: string;
    avatarUrl?: string;
}

export interface UpdateProfileResponse {
    user: User;
}