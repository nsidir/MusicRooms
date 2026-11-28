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

/** Emoji → user ids who reacted with it, in first-use order. */
export type Reactions = Record<string, string[]>;

export interface ChatMessage {
    id: string;
    sender?: string;
    senderId?: string;
    system?: boolean;
    text: string;
    gif?: ChatGif;
    timestamp: number;
    reactions?: Reactions;
}
