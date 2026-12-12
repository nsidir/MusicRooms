import React, { useEffect, useRef, useState } from 'react';
import { AppState, Text, View } from 'react-native';
import { useVideoPlayer, VideoPlayer, VideoView } from 'expo-video';
import { RoomVideoState, SyncManager } from '../systems/sync/SyncManager';
import { markStreamFailed, resolveStream, useStreamFailed } from '../systems/stream/resolve';
import { STREAM_USER_AGENT } from '../systems/stream/youtube';
import { isTrackEnd } from '../systems/stream/end';
import { useBackgroundPlayback } from '../systems/audio/backgroundPlayback';
import { useTrackAudioFailed } from '../systems/audio/roomAudio';
import AudioCover from './AudioCover';

interface Props {
    videoState: RoomVideoState;
    /** 0..100 — mix gain for this deck. */
    volume: number;
    /** Cover the picture (audio-only rooms); only the audio is streamed. */
    hideVideo: boolean;
    /** The audio engine plays this track (its stream failed): show the cover. */
    engine: boolean;
    playerRef: any;
    width: number;
    height: number;
    onReady: () => void;
    onChangeState: (state: string) => void;
}

/** Longest lead added to a seek to make up for the time it takes (s). */
const MAX_SEEK_LEAD_S = 2;

// Player settings live outside the component: the React Compiler treats a
// hook's return value as read-only.
const setup = (p: VideoPlayer) => {
    p.timeUpdateEventInterval = 0;
    p.showNowPlayingNotification = false; // the room's own notification (systems/audio/background)
    p.bufferOptions = { minBufferForPlayback: 1, preferredForwardBufferDuration: 20 };
};
const setVolume = (p: VideoPlayer, volume: number) => {
    p.volume = Math.max(0, Math.min(1, volume / 100));
    p.muted = volume <= 0;
};
const setBackground = (p: VideoPlayer, on: boolean) => { p.staysActiveInBackground = on; };
const setTime = (p: VideoPlayer, seconds: number) => { p.currentTime = Math.max(0, seconds); };
const setRate = (p: VideoPlayer, rate: number) => { p.playbackRate = rate; };

/**
 * Native player for a room track: the video's stream straight from YouTube
 * (no embed, so no ads), in a native player. Follows the room's play / pause;
 * the transport bar drives the room. A track whose stream can't be found or
 * played is marked failed, and DeckStage plays it from the server's audio.
 */
export default function StreamPlayer({ videoState, volume, hideVideo, engine, playerRef, width, height, onReady, onChangeState }: Props) {
    const { videoId, title, paused } = videoState;
    const failed = useStreamFailed(videoId);
    const audioFailed = useTrackAudioFailed(videoId);
    const background = useBackgroundPlayback();
    const player = useVideoPlayer(null, setup);
    const [active, setActive] = useState(AppState.currentState === 'active');

    // Ready means the stream for *this* track and mode has loaded
    const sourceKey = `${videoId}:${hideVideo ? 'a' : 'v'}`;
    const [readyKey, setReadyKey] = useState<string | null>(null);
    const ready = readyKey === sourceKey;
    const loadedKey = useRef<string | null>(null);
    const readyKeyRef = useRef<string | null>(null);

    // Seeks take a moment to buffer, during which the room moves on: lead
    // later seeks by about as long as the last one took (while playing)
    const seekLead = useRef(0.3);
    const seekStartedAt = useRef<number | null>(null);

    // Latest values for the event handlers
    const latest = useRef({ videoState, sourceKey, onReady, onChangeState });
    useEffect(() => { latest.current = { videoState, sourceKey, onReady, onChangeState }; });

    useEffect(() => {
        const sub = AppState.addEventListener('change', s => setActive(s === 'active'));
        return () => sub.remove();
    }, []);

    // Load the track's stream, starting where the room is
    useEffect(() => {
        if (failed) return;
        let cancelled = false;
        player.pause();
        resolveStream(videoId, hideVideo)
            .then(stream => {
                if (cancelled) return;
                loadedKey.current = sourceKey;
                player.replace({
                    uri: stream.uri,
                    contentType: stream.contentType,
                    headers: { 'User-Agent': STREAM_USER_AGENT },
                    metadata: { title: title || videoId, artwork: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` },
                });
                setTime(player, SyncManager.getExpectedTime(latest.current.videoState));
            })
            .catch(() => { if (!cancelled) markStreamFailed(videoId); });
        return () => { cancelled = true; };
        // title: only shown in metadata; a rename shouldn't reload the stream
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sourceKey, failed, player]);

    useEffect(() => {
        const subs = [
            player.addListener('statusChange', ({ status }) => {
                if (status === 'readyToPlay') {
                    const started = seekStartedAt.current;
                    if (started !== null) {
                        seekStartedAt.current = null;
                        const took = (Date.now() - started) / 1000;
                        // A seek inside the buffer never leaves readyToPlay: ignore the next unrelated one
                        if (took < MAX_SEEK_LEAD_S * 2) seekLead.current = Math.min(MAX_SEEK_LEAD_S, (seekLead.current + took) / 2);
                    }
                    const key = loadedKey.current;
                    if (readyKeyRef.current !== key) {
                        readyKeyRef.current = key;
                        setReadyKey(key);
                        latest.current.onReady();
                    }
                } else if (status === 'loading') {
                    latest.current.onChangeState('buffering');
                } else if (status === 'error') {
                    markStreamFailed(latest.current.videoState.videoId);
                }
            }),
            player.addListener('playingChange', ({ isPlaying }) => {
                latest.current.onChangeState(isPlaying ? 'playing' : 'paused');
            }),
            // Arrives in the background too, where JS timers don't run.
            // Only this track's stream ending where the room is counts as its end.
            player.addListener('playToEnd', () => {
                const { videoState: room, sourceKey: key } = latest.current;
                if (readyKeyRef.current !== key) return;
                if (!isTrackEnd(SyncManager.getExpectedTime(room), player.duration)) return;
                latest.current.onChangeState('ended');
            }),
        ];
        return () => subs.forEach(s => s.remove());
    }, [player]);

    useEffect(() => { setVolume(player, volume); }, [player, volume]);
    useEffect(() => { setBackground(player, background); }, [player, background]);

    // Follow the room's play / pause. In the background with background
    // playback off the player stays paused until the app comes back.
    useEffect(() => {
        if (!ready) return;
        if (paused || (!active && !background)) player.pause();
        else player.play();
    }, [player, ready, paused, active, background]);

    // Imperative facade for the sync layer (same shape as the web player's)
    useEffect(() => {
        if (!playerRef) return;
        playerRef.current = {
            seekTo: (seconds: number) => {
                try {
                    const lead = latest.current.videoState.paused ? 0 : seekLead.current;
                    seekStartedAt.current = Date.now();
                    setTime(player, seconds + lead);
                } catch { }
            },
            getCurrentTime: async () => { try { return player.currentTime; } catch { return 0; } },
            // 0 (unknown) until this track's stream is ready: the player still
            // holds the previous song's, whose length would time a mix-out now
            getDuration: async () => {
                if (readyKeyRef.current !== latest.current.sourceKey) return 0;
                try { return player.duration; } catch { return 0; }
            },
            playVideo: () => { try { player.play(); } catch { } },
            pauseVideo: () => { try { player.pause(); } catch { } },
            setPlaybackRate: (rate: number) => { try { setRate(player, rate); } catch { } },
        };
        return () => { playerRef.current = null; };
    }, [player, playerRef]);

    return (
        <View style={{ width, height, backgroundColor: 'black' }}>
            {!hideVideo && !failed && (
                <VideoView player={player} style={{ width, height }} nativeControls={false} contentFit="contain" />
            )}
            {(hideVideo || failed) && <AudioCover video={videoState} />}
            {failed && !engine && (
                <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 8, alignItems: 'center' }}>
                    <Text className="text-gray-400 text-xs">{audioFailed ? 'Couldn’t load this song' : 'Loading from the server…'}</Text>
                </View>
            )}
        </View>
    );
}
