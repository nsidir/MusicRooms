import React, { useRef, useEffect, useLayoutEffect, useMemo, useState, useCallback } from 'react';
import YouTube, { YouTubeProps } from 'react-youtube';
import { View } from 'react-native';
import { RoomVideoState, SyncManager } from '../systems/sync/SyncManager';
import TapToListen from './TapToListen';
import AudioCover from './AudioCover';

interface Props {
    videoState: RoomVideoState;
    isDJ: boolean;
    /** Enforce play/pause from `videoState` (listeners, and any deck the DJ isn't driving). */
    controlled: boolean;
    /** 0..100 — mix gain for this deck. */
    volume: number;
    /** Offer "Tap to listen" when autoplay is blocked (visible deck only). */
    allowJoinOverlay: boolean;
    /** Cover the picture (audio-only rooms). */
    hideVideo: boolean;
    onReady: () => void;
    onChangeState: (state: string) => void;
    onPlayerError: (reason: string) => void;
    playerRef: any; // parent-facing facade: seekTo / getCurrentTime / getDuration / playVideo / pauseVideo / setPlaybackRate
    width: number;
    height: number;
}

const YT_STATE_MAP: { [key: number]: string } = {
    [-1]: 'unstarted',
    0: 'ended',
    1: 'playing',
    2: 'paused',
    3: 'buffering',
    5: 'cued'
};

// IFrame API error codes → the same reason strings react-native-youtube-iframe
// uses, so the sync layer handles both platforms uniformly.
const YT_ERROR_MAP: { [key: number]: string } = {
    2: 'invalid_parameter',
    5: 'html5_error',
    100: 'video_not_found',
    101: 'embed_not_allowed',
    150: 'embed_not_allowed'
};

// Apply a deck volume. Muting at 0 guarantees silence even if the player
// briefly starts before the volume call lands (e.g. while warming up a deck).
const applyVolume = (player: any, volume: number) => {
    if (!player) return;
    try {
        player.setVolume?.(Math.round(volume));
        if (volume <= 0) player.mute?.();
        else player.unMute?.();
    } catch (e) { }
};

/**
 * Call a YouTube player method, ignoring failures. react-youtube destroys
 * the player and builds a new iframe on every videoId change; a call on the
 * old one in that window throws ("Cannot read properties of null (reading
 * 'src')") — from inside a React effect, that unmounted the whole app.
 */
const safeCall = (player: any, method: string, ...args: any[]) => {
    try {
        return player?.[method]?.(...args);
    } catch {
        return undefined;
    }
};

export default function WebMusicPlayer({ videoState, isDJ, controlled, volume, allowJoinOverlay, hideVideo, onReady, onChangeState, onPlayerError, playerRef, width, height }: Props) {
    const internalPlayerRef = useRef<any>(null);
    const [playerState, setPlayerState] = useState('unstarted');
    const [showJoinOverlay, setShowJoinOverlay] = useState(false);
    const volumeRef = useRef(volume);

    // A new video means a new player (see safeCall): forget the old one until
    // the new one is ready, so nothing talks to a destroyed iframe. Layout
    // effect: runs before this component's other effects in the same commit.
    const firstVideo = useRef(true);
    useLayoutEffect(() => {
        if (firstVideo.current) {
            firstVideo.current = false;
            return;
        }
        internalPlayerRef.current = null;
        setPlayerState('unstarted');
    }, [videoState.videoId]);

    const onPlayerReady = (event: any) => {
        internalPlayerRef.current = event.target;
        applyVolume(event.target, volumeRef.current);
        onReady();
    };

    const onPlayerStateChange = (event: any) => {
        // The IFrame player restores its saved volume / mute (shared by every
        // player on the page) when a video loads, and we only send the volume
        // when it changes: re-assert it on every transition so a deck meant to
        // be silent or mid-fade never blares at full volume
        applyVolume(event.target, volumeRef.current);
        const stateStr = YT_STATE_MAP[event.data] || 'unknown';
        setPlayerState(stateStr);
        onChangeState(stateStr);
    };

    const onPlayerErrorEvent = (event: any) => {
        onPlayerError(YT_ERROR_MAP[event.data] || 'unknown');
    };

    // Expose a stable imperative facade to the sync system
    useEffect(() => {
        if (!playerRef) return;
        playerRef.current = {
            seekTo: (seconds: number, allowSeekAhead: boolean) => {
                try { internalPlayerRef.current?.seekTo?.(seconds, allowSeekAhead); } catch (e) { }
            },
            getCurrentTime: async () => {
                try { return internalPlayerRef.current?.getCurrentTime?.() ?? 0; } catch (e) { return 0; }
            },
            getDuration: async () => {
                try { return internalPlayerRef.current?.getDuration?.() ?? 0; } catch (e) { return 0; }
            },
            playVideo: () => {
                try { internalPlayerRef.current?.playVideo?.(); } catch (e) { }
            },
            pauseVideo: () => {
                try { internalPlayerRef.current?.pauseVideo?.(); } catch (e) { }
            },
            // Closest rate YouTube offers (it rounds unsupported ones itself, towards 1)
            setPlaybackRate: (rate: number) => {
                try {
                    const p = internalPlayerRef.current;
                    if (!p?.setPlaybackRate) return;
                    const rates: number[] = p.getAvailablePlaybackRates?.() ?? [];
                    const target = rates.length
                        ? rates.reduce((best, r) => (Math.abs(r - rate) < Math.abs(best - rate) ? r : best), rates[0])
                        : rate;
                    if (p.getPlaybackRate?.() !== target) p.setPlaybackRate(target);
                } catch (e) { }
            }
        };
        return () => { playerRef.current = null; };
    }, [playerRef]);

    useEffect(() => {
        volumeRef.current = volume;
        applyVolume(internalPlayerRef.current, volume);
    }, [volume]);

    // Enforcement: follow the room's play/pause state imperatively.
    // (The DJ drives their own current deck via the visible controls.)
    useEffect(() => {
        const player = internalPlayerRef.current;
        if (!controlled || !player) return;

        if (videoState.paused && (playerState === 'playing' || playerState === 'buffering')) {
            safeCall(player, 'pauseVideo');
        } else if (!videoState.paused && (playerState === 'paused' || playerState === 'cued' || playerState === 'unstarted')) {
            safeCall(player, 'playVideo');
        }
    }, [videoState.paused, playerState, controlled]);

    // Browsers block unmuted autoplay without a user gesture. If we should be
    // playing but aren't after a moment, offer a tap-to-join button.
    useEffect(() => {
        const stuck = allowJoinOverlay && controlled && !videoState.paused &&
            (playerState === 'unstarted' || playerState === 'paused' || playerState === 'cued');

        if (!stuck) {
            setShowJoinOverlay(false);
            return;
        }
        const timer = setTimeout(() => setShowJoinOverlay(true), 1500);
        return () => clearTimeout(timer);
    }, [playerState, videoState.paused, controlled, allowJoinOverlay]);

    const handleJoinPlayback = useCallback(() => {
        const player = internalPlayerRef.current;
        if (!player) return;
        try {
            player.seekTo(SyncManager.getExpectedTime(videoState), true);
            player.playVideo();
        } catch (e) { }
    }, [videoState]);

    // Each new player autoplays at YouTube's saved volume until onReady sets
    // ours: start it muted when it's meant to be silent (a preloading or parked
    // deck), so it can't blip at full volume. Fixed per video, because any
    // playerVars change makes react-youtube rebuild the player.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const startMuted = useMemo(() => volume <= 0, [videoState.videoId]);

    const opts: YouTubeProps['opts'] = {
        height: height.toString(),
        width: width.toString(),
        playerVars: {
            autoplay: 1,
            mute: startMuted ? 1 : 0,
            controls: isDJ ? 1 : 0,
            disablekb: isDJ ? 0 : 1,
            modestbranding: 1,
            rel: 0,
            origin: typeof window !== 'undefined' ? window.location.origin : undefined,
        },
    };

    return (
        <View style={{ width, height, overflow: 'hidden' }}>
            <YouTube
                key={isDJ ? 'dj' : 'listener'}
                videoId={videoState.videoId}
                opts={opts}
                onReady={onPlayerReady}
                onStateChange={onPlayerStateChange}
                onError={onPlayerErrorEvent}
            />
            {hideVideo && <AudioCover video={videoState} />}
            {showJoinOverlay && <TapToListen onPress={handleJoinPlayback} />}
        </View>
    );
}
