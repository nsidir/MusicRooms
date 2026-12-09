/// <reference types="node" />
/** Pasting images into the chat box. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clipboardImage } from '../systems/chat/paste';

const item = (kind: string, type: string, file: Blob | null = null) => ({ kind, type, getAsFile: () => file });

test('clipboardImage: finds a pasted image among other entries', () => {
    const png = new Blob(['x'], { type: 'image/png' });
    assert.equal(clipboardImage({ items: [item('string', 'text/html'), item('file', 'image/png', png)] }), png);
});

test('clipboardImage: null for text, other files or no clipboard', () => {
    assert.equal(clipboardImage({ items: [item('string', 'text/plain')] }), null);
    assert.equal(clipboardImage({ items: [item('file', 'application/pdf', new Blob(['x']))] }), null);
    assert.equal(clipboardImage({ items: null }), null);
    assert.equal(clipboardImage(null), null);
});
