export type RoomRole = 'owner' | 'dj' | 'member';

export interface Room {
    id: string;
    name: string;
    description: string | null;
    style: string;
    isPrivate: boolean;
    ownerId: string | null;
    createdAt: string; // ISO timestamp
    updatedAt: string; // ISO timestamp
}

export interface RoomMember {
    userId: string;
    username: string;
    avatarUrl: string | null;
    role: RoomRole;
    joinedAt: string; // ISO timestamp
}

export interface RoomMembership {
    id: string;
    roomId: string;
    userId: string;
    role: RoomRole;
    joinedAt: string; // ISO timestamp
}

export interface RoomWithRole {
    room: Room;
    role: RoomRole;
    joinedAt: string; // ISO timestamp
}

export interface ListRoomsResponse {
    rooms: Room[];
}

export interface GetRoomResponse {
    room: Room;
    members: RoomMember[];
}

export interface GetMyRoomsResponse {
    rooms: RoomWithRole[];
}

export interface CreateRoomRequest {
    name: string;
    description?: string;
    style?: string;
    isPrivate?: boolean;
}

export interface CreateRoomResponse {
    room: Room;
}

export interface UpdateRoomRequest {
    name?: string;
    description?: string;
    style?: string;
    isPrivate?: boolean;
}

export interface UpdateRoomResponse {
    room: Room;
}

export interface JoinRoomResponse {
    room: Room;
    membership: RoomMembership;
}