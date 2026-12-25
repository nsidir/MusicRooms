import type { ChatMessage } from './types';

/** Messages over a full-screen video at one time. */
export const MAX_FLOATING = 4;
const HOLD_MS = 6000;
const HOLD_PER_CHAR_MS = 50;
const MAX_HOLD_MS = 12000;

export interface FloatingMessage {
    message: ChatMessage;
    /** Making room for newer ones: it fades out early. */
    leaving: boolean;
}

/** What people write floats; notices (someone joined, a song started) don't. */
export const addFloating = (list: FloatingMessage[], message: ChatMessage): FloatingMessage[] => {
    if (message.system || list.some(f => f.message.id === message.id)) return list;
    const next = [...list, { message, leaving: false }];
    const oldest = next.length - MAX_FLOATING;
    return next.map((f, i) => (i < oldest && !f.leaving ? { ...f, leaving: true } : f));
};

/** How long a message stays, ms: longer ones take longer to read. */
export const holdTime = (text: string): number => Math.min(MAX_HOLD_MS, HOLD_MS + text.length * HOLD_PER_CHAR_MS);
