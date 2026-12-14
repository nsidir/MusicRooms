/**
 * Native background playback for the room's music:
 * - on (default): a media notification for the current song, which runs
 *   Android's foreground service so the app keeps playing, whether the audio
 *   engine or a YouTube player plays the song (see YoutubeEmbed); iOS plays
 *   the engine in the background through the `playback` audio session
 *   (UIBackgroundModes audio, added by react-native-audio-api's config plugin).
 * - off: the audio context is suspended while the app is in the background
 *   and resumed when it comes back (the YouTube players pause themselves).
 */
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { AudioManager, PlaybackNotificationManager } from 'react-native-audio-api';
import { RoomVideoState, SyncManager } from '../sync/SyncManager';
import { pauseRoom, resumeRoom } from '../sync/transport';
import { getAudioContext, resumeAudioContext, setAudioContextHeld } from './context.native';
import { getBackgroundPlayback, useBackgroundPlayback } from './backgroundPlayback';
import { roomAudio } from './roomAudio';

/** Notification buttons the room never offers (the DJ gets play / pause). */
const UNUSED_CONTROLS = ['stop', 'nextTrack', 'previousTrack', 'skipForward', 'skipBackward', 'seekTo'] as const;

if (Platform.OS === 'ios') {
    try {
        AudioManager.setSystemOptions({ ios: { category: 'playback' } });
    } catch {
        // audio session unavailable
    }
}

// Background playback off: hold the context while the app is away
AppState.addEventListener('change', state => {
    if (state === 'active') {
        setAudioContextHeld(false);
        void resumeAudioContext().then(() => roomAudio.reconcile(true));
    } else if (state === 'background' && !getBackgroundPlayback()) {
        setAudioContextHeld(true);
        void getAudioContext()?.suspend().catch(() => { });
    }
});

/**
 * Keep the media notification in step with the room's song, whether the
 * engine or a YouTube player plays it. The DJ gets working play / pause
 * buttons; listeners get none.
 */
export const useBackgroundAudio = (video: RoomVideoState | null, roomId: string, isDJ: boolean) => {
    const enabled = useBackgroundPlayback();
    const show = enabled && !!video;
    const title = video?.title || video?.videoId;
    const videoId = video?.videoId;
    const paused = !!video?.paused;
    const duration = (videoId ? roomAudio.duration(videoId) : null) ?? video?.analysis?.duration ?? null;

    // The buttons act on the room as it is when pressed
    const latest = useRef({ video, roomId });
    useEffect(() => { latest.current = { video, roomId }; });

    useEffect(() => {
        if (!show || !videoId || !video) {
            PlaybackNotificationManager.hide().catch(() => { });
            return;
        }
        PlaybackNotificationManager.show({
            title,
            artist: 'MusicRooms',
            artwork: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            state: paused ? 'paused' : 'playing',
            ...(duration ? { duration, elapsedTime: SyncManager.getExpectedTime(video) } : {}),
        })
            .then(async () => {
                for (const control of UNUSED_CONTROLS) await PlaybackNotificationManager.enableControl(control, false);
                await PlaybackNotificationManager.enableControl('play', isDJ);
                await PlaybackNotificationManager.enableControl('pause', isDJ);
            })
            .catch(() => { });
        // video: only its title / id / paused / duration change what is shown
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [show, title, videoId, paused, duration, isDJ]);

    useEffect(() => {
        if (!isDJ) return;
        const act = (action: typeof pauseRoom) => () => {
            const { video: current, roomId: room } = latest.current;
            if (current) action(room, current);
        };
        const subs = [
            PlaybackNotificationManager.addEventListener('playbackNotificationPlay', act(resumeRoom)),
            PlaybackNotificationManager.addEventListener('playbackNotificationPause', act(pauseRoom)),
        ];
        return () => subs.forEach(s => s?.remove());
    }, [isDJ]);

    useEffect(() => () => { PlaybackNotificationManager.hide().catch(() => { }); }, []);
};
