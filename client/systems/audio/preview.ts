/**
 * Transition preview API (local playback of a blend, used by the editor's
 * play button). This is a placeholder until the audio engine lands: it keeps
 * the contract and reports that preview is unavailable.
 */
import { ResolvedTransition } from '../mix/types';

export interface PreviewRequest {
    fromVideoId: string;
    toVideoId: string;
    spec: ResolvedTransition;   // automation + length (s)
    mixStart: number;           // seconds into the outgoing track where the blend starts
    inStart: number;            // seconds into the incoming track at the blend start
    preroll?: number;           // seconds of the outgoing track before the blend (default 4)
    postroll?: number;          // seconds of the incoming track after the blend (default 4)
}

export interface PreviewHandle {
    stop(): void;
    /** 0..1 progress through the whole preview (preroll + blend + postroll). */
    progress(): number;
    /** Resolves when playback finishes or is stopped. */
    done: Promise<void>;
}

export function isAudioEngineSupported(): boolean {
    return false;
}

/** Rejects if audio can't be loaded. Plays locally only (never touches the room). */
export async function previewTransition(_req: PreviewRequest): Promise<PreviewHandle> {
    throw new Error('Audio engine not available');
}
