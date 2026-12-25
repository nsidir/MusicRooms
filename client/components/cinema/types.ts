import type { ConvertedStream } from '../../services/cinema';
import type { PlayerEvent } from '../../systems/cinema/sync';

/** Imperative facade over the platform video player (HTML <video> or a WebView). */
export interface CinemaPlayerHandle {
    play(): Promise<boolean>; // false = blocked by autoplay rules
    pause(): void;
    seekTo(seconds: number): void;
    setRate(rate: number): void;
    currentTime(): number;
    duration(): number | null;
    isPaused(): boolean;
    isBuffering(): boolean;
    setMuted(muted: boolean): void;
    setVolume(volume: number): void; // 0..1
    /** Show a WebVTT document as the subtitle track; null hides subtitles. */
    setSubtitle(vtt: string | null): void;
    fullscreen(): void;
}

export interface CinemaPlayerProps {
    src: string;
    /** Web: play this instead of `src`, whose sound browsers can't decode. */
    converted?: ConvertedStream | null;
    poster?: string | null;
    /** Show the player's own controls (the DJ drives the room with them). */
    controls: boolean;
    onReady: () => void;
    onEvent: (event: PlayerEvent) => void;
    onError: (message: string) => void;
}
