import React, { MutableRefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import WebView, { WebViewMessageEvent } from 'react-native-webview';
import type { ShouldStartLoadRequest } from 'react-native-webview/lib/WebViewTypes';
import {
    EMBED_AD, EMBED_BRIDGE_SCRIPT, EMBED_ERRORS, EMBED_NO_ADS_SCRIPT, EMBED_PAGE_URL, EMBED_REPLY, EMBED_STATES,
    EMBED_USER_AGENT, EmbedPacing, embedCommand, embedPageUrl, embedQuery, enforcement, parksInBackground
} from '../systems/sync/youtubeEmbed';
import { useBackgroundPlayback } from '../systems/audio/backgroundPlayback';

interface Props {
    videoId: string;
    /** The room wants this deck playing. */
    play: boolean;
    /** Hold the player to `play` (every deck the DJ isn't driving by hand). */
    controlled: boolean;
    /** 0..100 */
    volume: number;
    /** YouTube's own controls. Fixed for the player's life: re-key to change. */
    controls: boolean;
    /**
     * The player's box (16:9). The player page sizes the video from the
     * page's width alone, so the WebView must be exactly this wide, or a
     * wider WebView crops the bottom of the video.
     */
    width: number;
    height: number;
    /** Gets the player facade (same shape as the web player's, plus isSteady). */
    playerRef: MutableRefObject<any>;
    onReady: () => void;
    onChangeState: (state: string) => void;
    onError: (reason: string) => void;
}

/** A query the page doesn't answer in this long fails (ms). */
const QUERY_TIMEOUT_MS = 1500;
/**
 * A pause is passed on only once it lasts this long (ms): scrubbing with
 * YouTube's controls, or an ad starting, pauses the player for a moment, and
 * on the DJ's deck each pause would pause the whole room.
 */
const PAUSE_SETTLE_MS = 600;
/** How often a held deck is checked against the room, and the watchdog runs (ms). */
const WATCH_MS = 2000;
/** A deck that should play but hasn't for this long (still loading, or black) is reloaded (ms). */
const STALL_MS = 15_000;
/** Likewise for one that says it plays but whose time doesn't move (ms). */
const FROZEN_MS = 10_000;
/** Reloads that don't help wait up to this many times longer before the next. */
const MAX_RELOAD_BACKOFF = 4;
/**
 * Tells the patched Android WebView to stay visible to Chromium in the
 * background (see patches/react-native-webview+13.16.1.patch): hidden, its
 * video would pause and its timers be throttled.
 */
const KEEP_PLAYING = { keepPlayingInBackground: true };

type Query = (value: unknown) => void;

/**
 * The native YouTube player: the IFrame player API in a WebView (see
 * systems/sync/youtubeEmbed for the page and its scripts).
 *
 * Beyond play / pause / volume from the props, it keeps the picture going:
 * - a deck the room holds is put back to the room's play / pause whenever
 *   the player drifts from it (the phone pausing the WebView in the
 *   background, a tap on the video, an ad), as the web player does;
 * - the sync layer checks drift only while the player plays steadily, and
 *   seeks are led by about as long as they take (EmbedPacing);
 * - ads are stripped from YouTube's data, skipped if one plays anyway, and
 *   hidden from the room while they show;
 * - a page whose renderer died, or a player stuck for long (black), is
 *   reloaded and lines up with the room again (onReady);
 * - in the background only a deck you hear keeps playing, and only with
 *   background playback on. The others are paused here ("parked") without
 *   telling the room, and line up with it again when they're back (onReady).
 */
export default function YoutubeEmbed({ videoId, play, controlled, volume, controls, width, height, playerRef, onReady, onChangeState, onError }: Props) {
    const webRef = useRef<WebView>(null);
    // A new generation is a fresh page (reload), starting on the video of the moment
    const [page, setPage] = useState({ generation: 0, videoId });
    const [ready, setReady] = useState(false);
    const [playerState, setPlayerState] = useState('unstarted');
    const [active, setActive] = useState(AppState.currentState !== 'background');
    const backgroundPlayback = useBackgroundPlayback();
    const parked = parksInBackground(active, backgroundPlayback, volume);
    const parkedRef = useRef(parked);

    const pacing = useRef<EmbedPacing | null>(null);
    if (pacing.current === null) pacing.current = new EmbedPacing();
    const readyRef = useRef(false);
    // The video the page's player holds
    const loadedVideo = useRef(videoId);
    const queries = useRef<Map<number, Query> | null>(null);
    if (queries.current === null) queries.current = new Map();
    const nextQuery = useRef(0);
    const pendingPause = useRef<ReturnType<typeof setTimeout> | null>(null);
    // Watchdog: when the player last got anywhere, and how many reloads haven't helped
    const progressAt = useRef(0);
    const sample = useRef<{ time: number; at: number } | null>(null);
    const reloads = useRef(0);
    const lastReloadAt = useRef(0);

    // Latest props for the callbacks below
    const latest = useRef({ videoId, play, controlled, volume, onReady, onChangeState, onError });
    useEffect(() => { latest.current = { videoId, play, controlled, volume, onReady, onChangeState, onError }; });

    const inject = useCallback((js: string) => { webRef.current?.injectJavaScript(js); }, []);
    const run = useCallback((cmd: string, arg?: unknown) => {
        if (readyRef.current) inject(embedCommand(cmd, arg));
    }, [inject]);

    const query = useCallback((what: 'time' | 'duration') => new Promise<number>((resolve, reject) => {
        const pending = queries.current;
        if (!readyRef.current || !pending) {
            reject(new Error('player not ready'));
            return;
        }
        const id = ++nextQuery.current;
        const timer = setTimeout(() => {
            pending.delete(id);
            reject(new Error('player did not answer'));
        }, QUERY_TIMEOUT_MS);
        pending.set(id, value => {
            clearTimeout(timer);
            pending.delete(id);
            if (typeof value === 'number' && Number.isFinite(value)) resolve(value);
            else reject(new Error('no value'));
        });
        inject(embedQuery(id, what));
    }), [inject]);

    const clearPendingPause = useCallback(() => {
        if (pendingPause.current) clearTimeout(pendingPause.current);
        pendingPause.current = null;
    }, []);

    /** Pass a player state on to the room (a pause only once it lasts). */
    const forward = useCallback((state: string) => {
        clearPendingPause();
        if (state === 'paused') {
            pendingPause.current = setTimeout(() => {
                pendingPause.current = null;
                latest.current.onChangeState('paused');
            }, PAUSE_SETTLE_MS);
            return;
        }
        latest.current.onChangeState(state);
    }, [clearPendingPause]);

    /** Throw the page away and load a fresh one on the current video. */
    const reload = useCallback(() => {
        readyRef.current = false;
        setReady(false);
        clearPendingPause();
        queries.current?.forEach(answer => answer(null));
        pacing.current?.reset();
        setPlayerState('unstarted');
        reloads.current = Math.min(reloads.current + 1, MAX_RELOAD_BACKOFF);
        lastReloadAt.current = Date.now();
        progressAt.current = Date.now();
        sample.current = null;
        const next = latest.current.videoId;
        loadedVideo.current = next;
        setPage(p => ({ generation: p.generation + 1, videoId: next }));
    }, [clearPendingPause]);

    const onPlayerReady = useCallback(() => {
        readyRef.current = true;
        setReady(true);
        // In case the page finished loading after the player (it defines the bridge too)
        inject(EMBED_BRIDGE_SCRIPT);
        const { videoId: current, play, volume: level } = latest.current;
        const shouldPlay = play && !parkedRef.current;
        run('volume', Math.round(level));
        if (loadedVideo.current !== current) {
            loadedVideo.current = current;
            run(shouldPlay ? 'load' : 'cue', current);
        }
        run(shouldPlay ? 'play' : 'pause');
        progressAt.current = Date.now();
        latest.current.onReady();
    }, [inject, run]);

    const onPlayerState = useCallback((state: string) => {
        const p = pacing.current;
        if (!p) return;
        p.onState(state, Date.now());
        setPlayerState(state);
        if (state === 'playing' || state === 'ended') progressAt.current = Date.now();
        // YouTube restores its saved volume / mute when a video loads: keep ours
        run('volume', Math.round(latest.current.volume));
        // While an ad shows its states aren't the track's; parked, they're ours
        if (!p.ad && !parkedRef.current) forward(state);
    }, [run, forward]);

    const onAd = useCallback((showing: boolean) => {
        const p = pacing.current;
        if (!p || p.ad === showing) return;
        p.ad = showing;
        progressAt.current = Date.now();
        if (showing) clearPendingPause();
        else if (!parkedRef.current) forward(p.state); // catch the room up on where the track is now
    }, [forward, clearPendingPause]);

    const onMessage = useCallback((event: WebViewMessageEvent) => {
        let message: { eventType?: string; data?: any };
        try {
            message = JSON.parse(event.nativeEvent.data);
        } catch {
            return;
        }
        switch (message?.eventType) {
            case 'playerReady':
                onPlayerReady();
                break;
            case 'playerStateChange':
                onPlayerState(EMBED_STATES[String(message.data)] ?? 'unknown');
                break;
            case 'playerError': {
                const reason = EMBED_ERRORS[String(message.data)] ?? 'unknown';
                // The player's media pipeline failed: a fresh page usually plays again
                if (reason === 'html5_error' && Date.now() - lastReloadAt.current > STALL_MS * 2 ** reloads.current) reload();
                latest.current.onError(reason);
                break;
            }
            case EMBED_REPLY:
                queries.current?.get(message.data?.id)?.(message.data?.value);
                break;
            case EMBED_AD:
                onAd(message.data === true);
                break;
        }
    }, [onPlayerReady, onPlayerState, onAd, reload]);

    // The renderer was killed (memory, often while in the background) or
    // crashed: the WebView stays black, and must not be used again, until a
    // new one replaces it
    const onRenderGone = useCallback(() => {
        readyRef.current = false;
        setReady(false);
        setTimeout(reload, Math.max(0, 3000 - (Date.now() - lastReloadAt.current)));
    }, [reload]);

    useEffect(() => {
        const sub = AppState.addEventListener('change', state => setActive(state !== 'background'));
        return () => sub.remove();
    }, []);

    // Each new track: load it (playing) or cue it (a deck waiting its turn)
    useEffect(() => {
        if (!readyRef.current || loadedVideo.current === videoId) return;
        loadedVideo.current = videoId;
        progressAt.current = Date.now();
        sample.current = null;
        run(latest.current.play && !parkedRef.current ? 'load' : 'cue', videoId);
    }, [videoId, run]);

    useEffect(() => {
        progressAt.current = Date.now();
        run(play && !parkedRef.current ? 'play' : 'pause');
    }, [play, run]);

    // Parking: paused by us while the app is in the background. The room isn't
    // told (it plays on for everyone else); back, the deck plays again where
    // the room is now
    useEffect(() => {
        if (parked === parkedRef.current) return;
        parkedRef.current = parked;
        if (parked) {
            clearPendingPause();
            run('pause');
            return;
        }
        progressAt.current = Date.now();
        run(latest.current.play ? 'play' : 'pause');
        if (readyRef.current) latest.current.onReady();
    }, [parked, run, clearPendingPause]);

    useEffect(() => { run('volume', Math.round(volume)); }, [volume, run]);

    // Hold the deck to the room's play / pause. Checked on every state change
    // and every few seconds, as a call can be ignored (still loading)
    useEffect(() => {
        if (!ready || !controlled || parked) return;
        const hold = () => {
            const p = pacing.current;
            const action = p ? enforcement(latest.current.play, p.state) : null;
            if (action) run(action);
        };
        hold();
        const id = setInterval(hold, WATCH_MS);
        return () => clearInterval(id);
    }, [ready, controlled, parked, play, playerState, run]);

    // Watchdog: a deck that should play but gets nowhere for long is reloaded
    useEffect(() => {
        if (!ready || !play || !active) return;
        progressAt.current = Date.now();
        sample.current = null;
        const id = setInterval(async () => {
            const p = pacing.current;
            if (!p) return;
            // Not stuck: an ad, the track's end, or the DJ's own pause (the room follows it)
            if (p.ad || p.state === 'ended' || (!latest.current.controlled && p.state === 'paused')) {
                progressAt.current = Date.now();
                return;
            }
            if (p.state === 'playing') {
                try {
                    const time = await query('time');
                    const last = sample.current;
                    // Time moving on (not a seek's jump) is progress
                    if (last && p.seekAt <= last.at && time - last.time > 0.5) {
                        progressAt.current = Date.now();
                        reloads.current = 0;
                    }
                    if (!last || p.seekAt > last.at || time - last.time > 0.5) sample.current = { time, at: Date.now() };
                } catch {
                    // no answer: no progress
                }
            }
            const limit = (p.state === 'playing' ? FROZEN_MS : STALL_MS) * 2 ** reloads.current;
            if (Date.now() - progressAt.current > limit) reload();
        }, WATCH_MS);
        return () => clearInterval(id);
    }, [ready, play, active, query, reload]);

    // Coming back to the app: whatever stalled meanwhile gets a fresh start
    useEffect(() => {
        if (active) progressAt.current = Date.now();
    }, [active]);

    // Facade for the sync layer (same shape as the web player's)
    useEffect(() => {
        playerRef.current = {
            seekTo: (seconds: number) => {
                const p = pacing.current;
                if (!p || !readyRef.current) return;
                // Playing: land where the room will be once the seek has buffered
                const target = Math.max(0, seconds + (latest.current.play ? p.lead : 0));
                p.onSeek(Date.now());
                run('seek', target);
            },
            getCurrentTime: () => query('time'),
            // 0 (unknown) during an ad: its length isn't the track's
            getDuration: () => (pacing.current?.ad ? Promise.resolve(0) : query('duration').catch(() => 0)),
            playVideo: () => run('play'),
            pauseVideo: () => run('pause'),
            setPlaybackRate: (rate: number) => run('rate', rate),
            /** False while a seek buffers, an ad shows, or the player isn't playing: no drift checks then. */
            isSteady: () => pacing.current?.steady(Date.now()) ?? false,
        };
        return () => { playerRef.current = null; };
    }, [playerRef, run, query]);

    useEffect(() => {
        const pending = queries.current;
        return () => {
            clearPendingPause();
            pending?.forEach(answer => answer(null));
        };
    }, [clearPendingPause]);

    const source = useMemo(() => ({ uri: embedPageUrl(page.videoId, controls) }), [page, controls]);

    // Only the player page loads in the WebView (links in the player don't
    // navigate it). iOS asks for the player's iframe too: judged by its page
    const onShouldStartLoad = useCallback((request: ShouldStartLoadRequest) => {
        const url = request.mainDocumentURL || request.url;
        return url.startsWith(EMBED_PAGE_URL) || url === 'about:blank';
    }, []);

    return (
        <View style={{ width, height }}>
            <WebView
                key={page.generation}
                ref={webRef}
                source={source}
                style={styles.webView}
                originWhitelist={['*']}
                userAgent={EMBED_USER_AGENT}
                bounces={false}
                allowsInlineMediaPlayback
                mediaPlaybackRequiresUserAction={false}
                allowsFullscreenVideo
                injectedJavaScript={EMBED_BRIDGE_SCRIPT}
                injectedJavaScriptBeforeContentLoaded={EMBED_NO_ADS_SCRIPT}
                injectedJavaScriptBeforeContentLoadedForMainFrameOnly={false}
                injectedJavaScriptObject={KEEP_PLAYING}
                onShouldStartLoadWithRequest={onShouldStartLoad}
                onMessage={onMessage}
                onRenderProcessGone={onRenderGone}
                onContentProcessDidTerminate={onRenderGone}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    webView: { backgroundColor: 'transparent' },
});
