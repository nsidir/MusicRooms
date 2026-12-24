/**
 * The playlist a pasted link points to (pure), as the server takes it: a
 * YouTube playlist ID, or `spotify:playlist:<id>` / `spotify:album:<id>`.
 * Null when the text is not such a link. YouTube links that also hold a video
 * (watch?v=...&list=...) are matched here too: check for a video first.
 */
export const extractPlaylistId = (input: string): string | null => {
    const text = input.trim();
    const spotify = text.match(/(?:open\.spotify\.com\/(?:intl-[\w-]+\/)?(?:embed\/)?|^spotify:)(playlist|album)[/:]([A-Za-z0-9]{22})(?![A-Za-z0-9])/);
    if (spotify) return `spotify:${spotify[1]}:${spotify[2]}`;
    if (!/youtu(\.be|be\.com)/.test(text)) return null;
    return text.match(/[?&]list=([\w-]+)/)?.[1] ?? null;
};
