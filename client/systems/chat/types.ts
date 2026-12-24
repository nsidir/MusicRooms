/** A GIF from the KLIPY picker, as sent in a chat message (see server chatService). */
export interface ChatGif {
    slug: string;
    title: string;
    /** Message rendition (KLIPY-hosted webp / gif). */
    url: string;
    width: number;
    height: number;
    /** Smaller rendition for the picker grid. */
    preview: string;
}

/** An image uploaded to the server (see server uploadService); `url` is a /api/uploads/… path. */
export interface ChatImage {
    url: string;
    width: number;
    height: number;
}

/** Emoji → user ids who reacted with it, in first-use order. */
export type Reactions = Record<string, string[]>;

export interface ChatMessage {
    id: string;
    sender?: string;
    senderId?: string;
    system?: boolean;
    /** On a now-playing notice: the song. */
    track?: { videoId: string; title: string };
    text: string;
    gif?: ChatGif;
    image?: ChatImage;
    timestamp: number;
    reactions?: Reactions;
}
