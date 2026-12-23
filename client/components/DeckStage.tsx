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
import DeckGestures from './DeckGestures';
import { RoomVideoState } from '../systems/sync/SyncManager';
import { DeckRole } from '../systems/sync/useSyncPlayer';
import { clock } from '../systems/sync/Clock';
import { MixSettings, QueueItem, RoomTransition } from '../systems/mix/types';
import { resolveTransition, wantsPreload } from '../systems/mix/resolve';
import { DeckSlots, slotsFor } from '../systems/sync/deckSlots';
import { useRerenderAt } from '../systems/mix/useRerenderAt';
import { useAutoTransition } from '../systems/mix/useAutoTransition';
import { roomAudio, unlockRoomAudio, useRoomAudio } from '../systems/audio/roomAudio';
import { NativePlayback, playsServerAudio, shouldUseEngine } from '../systems/audio/mode';
import { useBackgroundAudio } from '../systems/audio/background';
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
    /** The transport bar drives playback (audio-only rooms, and phones playing server audio). */
    transportOnly: boolean;
    /** How a phone plays this room (see nativePlaybackFor); null on web. */
    nativePlayback: NativePlayback | null;
    /** The phone is sideways: the stage fills the screen. */
    fullscreen?: boolean;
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
 *    mix or gapless switch (on phones, any next song) starts instantly,
 *  - or just parks its last video, so the player stays mounted.
 */
export default function DeckStage({ currentVideo, transition, queue, mixSettings, isDJ, roomId, audioAvailable, hideVideo, transportOnly, nativePlayback, fullscreen = false, onDuration, large }: Props) {
    const { height: windowHeight } = useWindowDimensions();
    // The stage's measured size (the window's can leave out where hidden system bars were)
    const [stage, setStage] = useState({ width: 0, height: 0 });
    const onLayout = useCallback((event: any) => {
        const { width: w, height: h } = event.nativeEvent.layout;
        setStage(prev => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    }, []);
    const containerWidth = stage.width;

    // Web fullscreen of the whole frame, so both decks and the overlays come along
    const frameRef = useRef<any>(null);
    const [webFullscreen, setWebFullscreen] = useState(false);
    useEffect(() => {
        if (Platform.OS !== 'web') return;
        const onChange = () => setWebFullscreen(!!document.fullscreenElement && document.fullscreenElement === frameRef.current);
        document.addEventListener('fullscreenchange', onChange);
        return () => document.removeEventListener('fullscreenchange', onChange);
    }, []);
    const toggleFullscreen = () => {
        if (document.fullscreenElement) document.exitFullscreen();
        else frameRef.current?.requestFullscreen?.();
    };
    const canFullscreen = Platform.OS === 'web' && !hideVideo
        && typeof document !== 'undefined' && !!document.fullscreenEnabled;

    // 16:9, but by default never taller than half the window so the queue and
    // track input below the player stay on screen; full screen, all of it
    const height = fullscreen ? windowHeight : hideVideo ? AUDIO_ONLY_HEIGHT
        : videoHeight(containerWidth, windowHeight, webFullscreen ? 'fullscreen' : large ? 'large' : 'normal');
    // The player: 16:9, fitted inside the stage. Full screen, the stage is the
    // whole screen, whatever its shape: bars at the sides on wide phones, at
    // the top and bottom on narrower screens, never cropped.
    const fitWidth = fullscreen && stage.width > 0 && stage.height > 0
        ? Math.min(stage.width, stage.height * 16 / 9)
        : null;
    const playerWidth = fitWidth ?? height * 16 / 9;
    const playerHeight = fitWidth !== null ? fitWidth * 9 / 16 : height;

    const deckRefA = useRef<any>(null);
    const deckRefB = useRef<any>(null);
    // Phones: the player that has the next song ready takes over on a hard switch
    const [slotState, setSlotState] = useState<DeckSlots>({ uid: currentVideo.uid, deck: currentVideo.deck ?? 0, flipped: false });
    const decks = slotsFor(slotState, currentVideo.uid, currentVideo.deck ?? 0);
    const flipped = decks.flipped;
    // By server deck
    const straight = useMemo(() => [deckRefA, deckRefB], []);
    const crossed = useMemo(() => [deckRefB, deckRefA], []);
    const deckRefs = flipped ? crossed : straight;

    // With the player's own progress bar covered, the transport bar needs the length
    useEffect(() => {
        if (!transportOnly) return;
        const id = setInterval(async () => {
            try {
                const duration = await deckRefs[currentVideo.deck ?? 0].current?.getDuration?.();
                if (duration > 0) onDuration(currentVideo.videoId, duration);
            } catch {
                // player mid-load; retry next tick
            }
        }, 500);
        return () => clearInterval(id);
    }, [transportOnly, currentVideo.videoId, currentVideo.deck, deckRefs, onDuration]);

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
    } else if (next && (nativePlayback || wantsPreload(mixSettings, next))) {
        const introSkip = resolveTransition(mixSettings, currentVideo, next)?.introSkip ?? 0;
        spare = {
            video: { videoId: next.videoId, title: next.title, uid: next.uid, position: introSkip, startedAt: 0, paused: true },
            role: 'preload'
        };
    }

    const warm = nativePlayback && spare?.role === 'preload' ? spare.video.uid : undefined;
    if (decks !== slotState || decks.warm !== warm) setSlotState({ ...decks, warm });

    // By player: `curPlayer` is the one holding the current server deck
    const curPlayer = flipped ? other : cur;
    const keptA = useKeptVideo(curPlayer === 0 ? currentVideo : spare?.video ?? null);
    const keptB = useKeptVideo(curPlayer === 1 ? currentVideo : spare?.video ?? null);
    const kept = flipped ? [keptB, keptA] : [keptA, keptB];

    const slots: (DeckSlot | null)[] = [null, null];
    slots[cur] = { video: currentVideo, role: 'current' };
    slots[other] = spare ?? (kept[other] ? { video: kept[other] as RoomVideoState, role: 'idle' } : null);

    // Audio engine (when the server has audio): on web while DJ Mix is on; on
    // phones in music and hybrid rooms, never in YouTube rooms. It plays every
    // deck whose track audio loaded; the rest stays on the YouTube players
    const audio = useRoomAudio({
        roomId, currentVideo, transition, queue, isDJ,
        enabled: shouldUseEngine(mixSettings, queue, audioAvailable, undefined, nativePlayback)
    });
    const serverAudio = playsServerAudio(nativePlayback, audioAvailable);

    useBackgroundAudio(currentVideo, roomId, isDJ);

    // The DJ's double-tap / hold on the picture moves the room (see DeckGestures)
    const gestures = isDJ && nativePlayback === 'hybrid' && !hideVideo;
    const currentDuration = async (): Promise<number | null> => {
        const known = roomAudio.duration(currentVideo.videoId) ?? currentVideo.analysis?.duration;
        if (known) return known;
        const reported = await deckRefs[cur].current?.getDuration?.();
        return reported > 0 ? reported : null;
    };

    useAutoTransition({
        isDJ, roomId, currentVideo, transitionActive, queue, mixSettings, deckRefs,
        engineTiming
    });

    return (
        <View
            ref={frameRef}
            className={fullscreen
                ? "w-full bg-black overflow-hidden items-center"
                : "w-full bg-black rounded-xl overflow-hidden shadow-2xl shadow-primary/20 border border-gray-800 items-center justify-center"}
            style={{ height }}
            onLayout={onLayout}
        >
            {/* By player, so a swap never moves a mounted player in the view tree */}
            {[0, 1].map(player => {
                const i = flipped ? 1 - player : player;
                const slot = slots[i];
                return slot && (
                    <DeckPlayer
                        key={player}
                        video={slot.video}
                        role={slot.role}
                        transition={transitionActive ? ours : null}
                        scheduled={slot.role === 'current' && !!ours}
                        isDJ={isDJ}
                        roomId={roomId}
                        playerRef={deckRefs[i]}
                        engine={audio.active[i]}
                        hideVideo={hideVideo}
                        transportOnly={transportOnly}
                        serverAudio={serverAudio}
                        duck={audio.duck}
                        width={playerWidth}
                        height={playerHeight}
                    />
                );
            })}
            {gestures && <DeckGestures video={currentVideo} roomId={roomId} getDuration={currentDuration} />}
            {audio.needsUnlock && <TapToListen onPress={unlockRoomAudio} />}
            {canFullscreen && (
                <TouchableOpacity
                    onPress={toggleFullscreen}
                    accessibilityLabel={webFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                    className="absolute top-2 right-2 bg-black/60 p-2 rounded-full"
                    style={{ zIndex: 3 }}
                >
                    <Ionicons name={webFullscreen ? 'contract' : 'expand'} size={14} color="#ccc" />
                </TouchableOpacity>
            )}
        </View>
    );
}
