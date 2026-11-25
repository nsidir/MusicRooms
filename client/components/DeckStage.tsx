import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import DeckPlayer from './DeckPlayer';
import { RoomVideoState } from '../systems/sync/SyncManager';
import { DeckRole } from '../systems/sync/useSyncPlayer';
import { clock } from '../systems/sync/Clock';
import { MixSettings, QueueItem, RoomTransition } from '../systems/mix/types';
import { resolveTransition, wantsPreload } from '../systems/mix/resolve';
import { useRerenderAt } from '../systems/mix/useRerenderAt';
import { useAutoTransition } from '../systems/mix/useAutoTransition';

interface Props {
    currentVideo: RoomVideoState;
    transition: RoomTransition | null;
    queue: QueueItem[];
    mixSettings: MixSettings;
    isDJ: boolean;
    roomId: string;
}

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
export default function DeckStage({ currentVideo, transition, queue, mixSettings, isDJ, roomId }: Props) {
    const { height: windowHeight } = useWindowDimensions();
    const [containerWidth, setContainerWidth] = useState(0);
    const onLayout = useCallback((event: any) => setContainerWidth(event.nativeEvent.layout.width), []);

    // 16:9, but never taller than half the window so the queue and
    // track input below the player stay on screen
    const height = Math.min(
        containerWidth > 0 ? containerWidth * 9 / 16 : 220,
        Math.max(220, windowHeight * 0.5)
    );
    const width = height * 16 / 9;

    const deckRefA = useRef<any>(null);
    const deckRefB = useRef<any>(null);
    const deckRefs = useMemo(() => [deckRefA, deckRefB], []);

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

    useAutoTransition({ isDJ, roomId, currentVideo, transitionActive, queue, mixSettings, deckRefs });

    return (
        <View
            className="w-full bg-black rounded-xl overflow-hidden shadow-2xl shadow-primary/20 border border-gray-800 items-center"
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
                    width={width}
                    height={height}
                />
            ))}
        </View>
    );
}
