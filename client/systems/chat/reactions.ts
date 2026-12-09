/**
 * Chat reaction helpers (pure): reaction pills for a message, applying a
 * server update, and the quick-reaction list (recently used first).
 */
import type { ChatMessage, Reactions } from './types';

export interface ReactionPill {
    emoji: string;
    count: number;
    /** The viewer reacted with this emoji (pill highlighted; tapping removes it). */
    mine: boolean;
}

/** Pills in first-use order, empty ones dropped. */
export const reactionPills = (reactions: Reactions | undefined, userId: string | null): ReactionPill[] =>
    Object.entries(reactions || {})
        .filter(([, users]) => users.length > 0)
        .map(([emoji, users]) => ({ emoji, count: users.length, mine: !!userId && users.includes(userId) }));

/** Messages with one message's reactions replaced (from a `message_reactions` event). */
export const applyReactions = (messages: ChatMessage[], messageId: string, reactions: Reactions): ChatMessage[] =>
    messages.map(m => (m.id === messageId ? { ...m, reactions } : m));

/** Defaults for the quick-reaction row (music-room flavoured). */
export const DEFAULT_QUICK_REACTIONS = ['👍', '❤️', '😂', '🔥', '🎶', '😮', '😢', '🙏'];

/** Most recent first, unique, capped. */
export const pushRecent = (recent: string[], emoji: string, max = 24): string[] =>
    [emoji, ...recent.filter(e => e !== emoji)].slice(0, max);

/** Quick reactions: recently used ones first, topped up with the defaults. */
export const quickReactions = (recent: string[], count = 8): string[] =>
    [...new Set([...recent, ...DEFAULT_QUICK_REACTIONS])].slice(0, count);

/** Case-insensitive emoji search over names (every word of the query must match). */
export const searchEmoji = (all: [string, string][], query: string, limit = 120): [string, string][] => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const seen = new Set<string>();
    const out: [string, string][] = [];
    for (const entry of all) {
        if (seen.has(entry[0])) continue;
        const name = entry[1].toLowerCase();
        if (words.every(w => name.includes(w))) {
            seen.add(entry[0]);
            out.push(entry);
            if (out.length >= limit) break;
        }
    }
    return out;
};
