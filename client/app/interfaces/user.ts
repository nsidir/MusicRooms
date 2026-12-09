export interface User {
    userId: string;
    username: string;
    isGuest: boolean;
    avatarUrl: string | null;
    bio: string | null;
    /** Profile header image: an upload (/api/uploads/…) or https URL. */
    bannerUrl: string | null;
    /** Profile colours: a room palette id (systems/room/settings PALETTES). */
    palette: string;
    createdAt: number; // epoch ms
}

export interface GetUserResponse {
    user: User;
}

export interface GetAllUsersResponse {
    users: User[];
}

/** null or '' clears bio and images. */
export interface UpdateProfileRequest {
    bio?: string | null;
    avatarUrl?: string | null;
    bannerUrl?: string | null;
    palette?: string;
}

export interface UpdateProfileResponse {
    user: User;
}
// Public profile as returned by /api/users/:id and /api/users/username/:username
export interface Profile extends User {
    followerCount: number;
    followingCount: number;
    isFollowing: boolean; // whether the signed-in viewer follows this user
}

export interface GetProfileResponse {
    user: Profile;
}

// Compact user row for follower / following lists
export interface UserSummary {
    userId: string;
    username: string;
    avatarUrl: string | null;
    isGuest: boolean;
}

export interface ListUsersResponse {
    users: UserSummary[];
}

// A room the user owns and hasn't closed
export interface OwnedRoom {
    roomId: string;
    name: string;
    style: string;
    listeners: number;
    nowPlaying: string | null;
    createdAt: number; // epoch ms
}

export interface ListOwnedRoomsResponse {
    rooms: OwnedRoom[];
}
