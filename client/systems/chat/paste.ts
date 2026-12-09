/** The clipboard entries a paste event carries (the DataTransfer fields used here). */
export interface ClipboardLike {
    items?: ArrayLike<{ kind: string; type: string; getAsFile: () => Blob | null }> | null;
}

/** The first image in a paste, or null when it holds none (plain text, say). */
export const clipboardImage = (data: ClipboardLike | null | undefined): Blob | null => {
    const items = data?.items ? Array.from(data.items) : [];
    const image = items.find(item => item.kind === 'file' && item.type.startsWith('image/'));
    return image?.getAsFile() ?? null;
};
