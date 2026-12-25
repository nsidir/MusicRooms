import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { CinemaPlayerHandle, CinemaPlayerProps } from './types';

const MEDIA_ERRORS: Record<number, string> = {
    1: 'Playback was aborted.',
    2: 'A network error interrupted the stream.',
    3: "Your browser couldn't decode this video (often HEVC / x265 or an unusual audio codec). Ask the DJ to pick an MP4 or x264 stream.",
    4: "Your browser can't play this file format. Ask the DJ to pick an MP4 or x264 stream.",
};

/** Web: a plain HTML5 <video> streaming from the server's torrent endpoint. */
const CinemaPlayer = forwardRef<CinemaPlayerHandle, CinemaPlayerProps>(function CinemaPlayer(
    { src, poster, controls, onReady, onEvent, onError },
    ref
) {
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const bufferingRef = useRef(false);
    const subtitleUrlRef = useRef<string | null>(null);

    // The track is a blob: URL so it is same-origin whatever host serves the API
    const setSubtitle = (vtt: string | null) => {
        const v = videoRef.current;
        if (!v) return;
        v.querySelectorAll('track').forEach(t => t.remove());
        if (subtitleUrlRef.current) URL.revokeObjectURL(subtitleUrlRef.current);
        subtitleUrlRef.current = null;
        if (vtt === null) return;

        const url = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }));
        subtitleUrlRef.current = url;
        const track = document.createElement('track');
        track.kind = 'subtitles';
        track.label = 'Subtitles';
        track.src = url;
        track.default = true;
        v.appendChild(track);
        track.track.mode = 'showing';
    };

    useEffect(() => () => {
        if (subtitleUrlRef.current) URL.revokeObjectURL(subtitleUrlRef.current);
    }, []);

    useImperativeHandle(ref, () => ({
        play: async () => {
            const v = videoRef.current;
            if (!v) return false;
            try {
                await v.play();
                return true;
            } catch (e: any) {
                // AbortError = interrupted by our own pause / source change, not a failure.
                // Anything else (autoplay blocked, load failure) leaves the video paused.
                return e?.name === 'AbortError';
            }
        },
        pause: () => videoRef.current?.pause(),
        seekTo: (s) => {
            const v = videoRef.current;
            if (v && Number.isFinite(s)) v.currentTime = Math.max(0, s);
        },
        setRate: (r) => {
            const v = videoRef.current;
            if (v && Math.abs(v.playbackRate - r) > 1e-3) v.playbackRate = r;
        },
        currentTime: () => videoRef.current?.currentTime ?? 0,
        duration: () => {
            const d = videoRef.current?.duration;
            return d && Number.isFinite(d) ? d : null;
        },
        isPaused: () => videoRef.current?.paused ?? true,
        isBuffering: () => bufferingRef.current || (videoRef.current?.readyState ?? 0) < 3,
        setMuted: (m) => { if (videoRef.current) videoRef.current.muted = m; },
        setVolume: (vol) => { if (videoRef.current) videoRef.current.volume = Math.min(1, Math.max(0, vol)); },
        setSubtitle,
        fullscreen: () => {
            const v = videoRef.current as any;
            (v?.requestFullscreen || v?.webkitEnterFullscreen)?.call(v);
        },
    }), []);

    return (
        <video
            ref={videoRef}
            src={src}
            poster={poster || undefined}
            controls={controls}
            // The stage's own button fills the screen with its overlays too
            controlsList="nofullscreen"
            playsInline
            preload="auto"
            style={{ width: '100%', height: '100%', backgroundColor: 'black', objectFit: 'contain' }}
            onLoadedMetadata={onReady}
            onPlaying={() => { bufferingRef.current = false; onEvent('playing'); }}
            onPause={() => onEvent('paused')}
            onSeeked={() => onEvent('seeked')}
            onWaiting={() => { bufferingRef.current = true; onEvent('waiting'); }}
            onCanPlay={() => { bufferingRef.current = false; onEvent('canplay'); }}
            onEnded={() => onEvent('ended')}
            onError={() => {
                const code = videoRef.current?.error?.code ?? 0;
                onEvent('error');
                onError(MEDIA_ERRORS[code] || "The video couldn't be played.");
            }}
        />
    );
});

export default CinemaPlayer;
