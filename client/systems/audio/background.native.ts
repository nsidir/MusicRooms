/**
 * Native background playback for the room's server audio:
 * - on (default): a media notification for the current song, which runs
 *   Android's foreground service so the app keeps playing; iOS plays in the
 *   background through the `playback` audio session (UIBackgroundModes audio,
 *   added by react-native-audio-api's config plugin).
 * - off: the audio context is suspended while the app is in the background
 *   and resumed when it comes back.
 */
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { AudioManager, PlaybackNotificationManager } from 'react-native-audio-api';
import type { RoomVideoState } from '../sync/SyncManager';
import { getAudioContext, resumeAudioContext, setAudioContextHeld } from './context.native';
import { getBackgroundPlayback, useBackgroundPlayback } from './backgroundPlayback';
import { roomAudio } from './roomAudio';

const CONTROLS = ['play', 'pause', 'stop', 'nextTrack', 'previousTrack', 'skipForward', 'skipBackward', 'seekTo'] as const;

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

let controlsDisabled = false;

/** Keep the media notification in step with the room's song (only while the engine plays it). */
export const useBackgroundAudio = (video: RoomVideoState | null, engine: boolean) => {
    const enabled = useBackgroundPlayback();
    const show = enabled && engine && !!video;
    const title = video?.title || video?.videoId;
    const videoId = video?.videoId;
    const paused = !!video?.paused;

    useEffect(() => {
        if (!show || !videoId) {
            PlaybackNotificationManager.hide().catch(() => { });
            return;
        }
        PlaybackNotificationManager.show({
            title,
            artist: 'MusicRooms',
            artwork: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            state: paused ? 'paused' : 'playing',
        })
            .then(async () => {
                // The room (the DJ) decides what plays: no transport buttons on the notification
                if (controlsDisabled) return;
                controlsDisabled = true;
                for (const control of CONTROLS) await PlaybackNotificationManager.enableControl(control, false);
            })
            .catch(() => { });
    }, [show, title, videoId, paused]);

    useEffect(() => () => { PlaybackNotificationManager.hide().catch(() => { }); }, []);
};
