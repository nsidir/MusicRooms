'use no memo';
// Opted out of the React Compiler: this file computes values from the shared
// clock during render (playhead, blend gains, scheduled starts) and re-renders
// on a timer to advance them. Auto-memoization would cache those values on
// their props and freeze them.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import DeckPlayer from './DeckPlayer';
import TapToListen from './TapToListen';
import { RoomVideoState } from '../systems/sync/SyncManager';
import { DeckRole } from '../systems/sync/useSyncPlayer';
import { clock } from '../systems/sync/Clock';
import { MixSettings, QueueItem, RoomTransition } from '../systems/mix/types';
import { resolveTransition, wantsPreload } from '../systems/mix/resolve';
import { useRerenderAt } from '../systems/mix/useRerenderAt';
import { useAutoTransition } from '../systems/mix/useAutoTransition';
import { roomAudio, unlockRoomAudio, useRoomAudio } from '../systems/audio/roomAudio';
import { shouldUseEngine } from '../systems/audio/mode';
import { videoHeight } from '../systems/room/videoSize';

interface Props {
    currentVideo: RoomVideoState;
    transition: RoomTransition | null;
    queue: QueueItem[];
    mixSettings: MixSettings;
    isDJ: boolean;
    roomId: string;
    /** Server hint that track audio can be fetched (false = don't try the audio engine). */
    audioAvailable?: boolean;
    /** Audio-only room: a short strip with the cover art replaces the video. */
    hideVideo: boolean;
    /** Audio-only room: the current player's track length (s), for the transport bar. */
    onDuration: (videoId: string, duration: number) => void;
    /** Theater mode: the video may take most of the window height. */
    large?: boolean;
}

/** Height of the player frame when the video is hidden. */
const AUDIO_ONLY_HEIGHT = 128;

/** Current-track duration / position from the audio engine, when it plays it. */
const engineTiming = () => roomAudio.timing();

interface DeckSlot {
    video: RoomVideoState;
    role: DeckRole;
}

/**
 * Remember the last video a deck was given, so a deck with nothing to do can
 * park on it and stay mounted (re-creating a player is slow and can trip
 * browser autoplay rules). Uses React's "adjust state while rendering" pattern.
 */
const useKeptVideo = (video: RoomVideoState | null): RoomVideoState | null => {
    const [kept, setKept] = useState<RoomVideoState | null>(video);
    if (video && (video.videoId !== kept?.videoId || video.uid !== kept?.uid)) {
        setKept(video);
    }
    return video || kept;
};

/**
 * Two YouTube players ("decks") stacked in one frame, DJ-controller style.
 *
 * The server tells us which deck the current track is on. The other deck:
 *  - plays the outgoing track while a transition blends out,
 *  - otherwise warms up the next queued track (paused, silent) so the next
 *    mix or gapless switch starts instantly,
 *  - or just parks its last video, so the player stays mounted.
 */
export default function DeckStage({ currentVideo, transition, queue, mixSettings, isDJ, roomId, audioAvailable, hideVideo, onDuration, large }: Props) {
    const { height: windowHeight } = useWindowDimensions();
    const [containerWidth, setContainerWidth] = useState(0);
    const onLayout = useCallback((event: any) => setContainerWidth(event.nativeEvent.layout.width), []);

    // Web fullscreen of the whole frame, so both decks and the overlays come along
    const frameRef = useRef<any>(null);
    const [fullscreen, setFullscreen] = useState(false);
    useEffect(() => {
        if (Platform.OS !== 'web') return;
        const onChange = () => setFullscreen(!!document.fullscreenElement && document.fullscreenElement === frameRef.current);
        document.addEventListener('fullscreenchange', onChange);
        return () => document.removeEventListener('fullscreenchange', onChange);
    }, []);
    const toggleFullscreen = () => {
        if (document.fullscreenElement) document.exitFullscreen();
        else frameRef.current?.requestFullscreen?.();
    };
    const canFullscreen = Platform.OS === 'web' && !hideVideo
        && typeof document !== 'undefined' && !!document.fullscreenEnabled;

    // 16:9, but by default never taller than half the window so the queue
    // and track input below the player stay on screen
    const height = hideVideo ? AUDIO_ONLY_HEIGHT
        : videoHeight(containerWidth, windowHeight, fullscreen ? 'fullscreen' : large ? 'large' : 'normal');
    const width = height * 16 / 9;

    const deckRefA = useRef<any>(null);
    const deckRefB = useRef<any>(null);
    const deckRefs = useMemo(() => [deckRefA, deckRefB], []);

    // With the player's own progress bar covered, the transport bar needs the length
    useEffect(() => {
        if (!hideVideo) return;
        const id = setInterval(async () => {
            try {
                const duration = await deckRefs[currentVideo.deck ?? 0].current?.getDuration?.();
                if (duration > 0) onDuration(currentVideo.videoId, duration);
            } catch {
                // player mid-load; retry next tick
            }
        }, 500);
        return () => clearInterval(id);
    }, [hideVideo, currentVideo.videoId, currentVideo.deck, deckRefs, onDuration]);

    // Re-render when the blend finishes so the outgoing deck gets parked
    useRerenderAt([transition?.endsAt]);

    const ours = transition && transition.toUid === currentVideo.uid ? transition : null;
    const transitionActive = !!ours && clock.now() < ours.endsAt;

    const cur = currentVideo.deck ?? 0;
    const other = cur === 0 ? 1 : 0;

    // What the spare deck should be doing right now
    const next = queue[0];
    let spare: DeckSlot | null = null;
    if (transitionActive && ours) {
        spare = { video: ours.from, role: 'outgoing' };
    } else if (wantsPreload(mixSettings, next)) {
        const introSkip = resolveTransition(mixSettings, currentVideo, next)?.introSkip ?? 0;
        spare = {
            video: { videoId: next.videoId, title: next.title, uid: next.uid, position: introSkip, startedAt: 0, paused: true },
            role: 'preload'
        };
    }

    const keptA = useKeptVideo(cur === 0 ? currentVideo : spare?.video ?? null);
    const keptB = useKeptVideo(cur === 1 ? currentVideo : spare?.video ?? null);
    const kept = [keptA, keptB];

    const slots: (DeckSlot | null)[] = [null, null];
    slots[cur] = { video: currentVideo, role: 'current' };
    slots[other] = spare ?? (kept[other] ? { video: kept[other] as RoomVideoState, role: 'idle' } : null);

    // Web Audio engine, only while DJ Mix is on (and the server has audio):
    // plays every deck whose track audio loaded; the rest — and everything
    // with DJ Mix off, or on native — stays on YouTube audio
    const audio = useRoomAudio({
        roomId, currentVideo, transition, queue, isDJ,
        enabled: shouldUseEngine(mixSettings, queue, audioAvailable)
    });

    useAutoTransition({
        isDJ, roomId, currentVideo, transitionActive, queue, mixSettings, deckRefs,
        engineTiming
    });

    return (
        <View
            ref={frameRef}
            className="w-full bg-black rounded-xl overflow-hidden shadow-2xl shadow-primary/20 border border-gray-800 items-center justify-center"
            style={{ height }}
            onLayout={onLayout}
        >
            {slots.map((slot, i) => slot && (
                <DeckPlayer
                    key={i}
                    video={slot.video}
                    role={slot.role}
                    transition={transitionActive ? ours : null}
                    scheduled={slot.role === 'current' && !!ours}
                    isDJ={isDJ}
                    roomId={roomId}
                    playerRef={deckRefs[i]}
                    engine={audio.active[i]}
                    hideVideo={hideVideo}
                    duck={audio.duck}
                    width={width}
                    height={height}
                />
            ))}
            {audio.needsUnlock && <TapToListen onPress={unlockRoomAudio} />}
            {canFullscreen && (
                <TouchableOpacity
                    onPress={toggleFullscreen}
                    accessibilityLabel={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                    className="absolute top-2 right-2 bg-black/60 p-2 rounded-full"
                    style={{ zIndex: 3 }}
                >
                    <Ionicons name={fullscreen ? 'contract' : 'expand'} size={14} color="#ccc" />
                </TouchableOpacity>
            )}
        </View>
    );
}
