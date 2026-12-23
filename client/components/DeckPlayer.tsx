'use no memo';
// Opted out of the React Compiler: this file computes values from the shared
// clock during render (playhead, blend gains, scheduled starts) and re-renders
// on a timer to advance them. Auto-memoization would cache those values on
// their props and freeze them.

import React, { MutableRefObject, useEffect, useMemo, useReducer, useState } from 'react';
import { Platform, View } from 'react-native';
import MusicPlayer from './MusicPlayer';
import AudioCover from './AudioCover';
import { RoomVideoState, SyncManager } from '../systems/sync/SyncManager';
import { DeckRole, useSyncPlayer } from '../systems/sync/useSyncPlayer';
import { clock } from '../systems/sync/Clock';
import { gainsAt } from '../systems/mix/curves';
import { RoomTransition } from '../systems/mix/types';
import { useRerenderAt } from '../systems/mix/useRerenderAt';
import { listenerLevel, useListenerVolume } from '../systems/audio/listenerVolume';
import { needsStandIn } from '../systems/audio/mode';
import { useTrackAudioLoaded } from '../systems/audio/roomAudio';

interface Props {
    video: RoomVideoState;
    role: DeckRole;
    /** The active transition, if this deck is part of one. */
    transition: RoomTransition | null;
    /** The current track was started by a scheduled transition. */
    scheduled: boolean;
    isDJ: boolean;
    roomId: string;
    playerRef: MutableRefObject<any>;
    /**
     * The audio engine plays this deck's track: the player is a muted visual
     * that follows the room and never drives it.
     */
    engine: boolean;
    /** Audio-only room: the video is covered and the transport bar drives playback. */
    hideVideo: boolean;
    /**
     * Nobody uses the player's own controls (audio-only rooms, and phones
     * playing server audio): the transport bar drives playback.
     */
    transportOnly: boolean;
    /**
     * Every track plays from the server's audio (music rooms on phones): the
     * deck shows the cover, and a YouTube player is mounted only if this
     * track's audio failed.
     */
    serverAudio: boolean;
    /** Room playback level (ducked while a transition preview plays). */
    duck: number;
    width: number;
    height: number;
}

// Volume ramps: web players take imperative setVolume calls cheaply; on native
// each change is injected into a WebView, so update less often.
const RAMP_INTERVAL_MS = Platform.OS === 'web' ? 50 : 100;

const deckGain = (role: DeckRole, transition: RoomTransition | null): number => {
    if (role === 'preload' || role === 'idle') return 0;
    if (!transition) return role === 'current' ? 1 : 0;
    const g = gainsAt(transition.spec, transition.startAt, clock.now());
    return role === 'outgoing' ? g.out : g.in;
};

/** Gain of this deck (0..1), ramped against the shared clock during a transition. */
const useDeckGain = (role: DeckRole, transition: RoomTransition | null): number => {
    // Re-render on a fixed tick while blending; the gain itself is derived from the clock
    const [, tick] = useReducer((x: number) => x + 1, 0);

    useEffect(() => {
        if (!transition || role === 'preload' || role === 'idle') return;

        const interval = setInterval(() => {
            tick();
            if (clock.now() > transition.endsAt + 200) clearInterval(interval);
        }, RAMP_INTERVAL_MS);
        return () => clearInterval(interval);
    }, [role, transition]);

    return deckGain(role, transition);
};

/** How long the YouTube audio takes to fade out when the engine takes over (ms). */
const HANDOVER_MS = 150;

/**
 * Level (0..1) of the YouTube audio around an engine handover: ramps 1 → 0
 * over HANDOVER_MS when the engine takes over, and 0 → 1 when it lets go —
 * the engine fades the other way meanwhile, so the two never play at full
 * level together (jumping straight back to 1 was an audible volume spike).
 */
const useHandoverLevel = (engine: boolean): number => {
    // at = 0: no handover yet (initial state, no ramp)
    const [since, setSince] = useState({ engine, at: 0 });
    if (since.engine !== engine) setSince({ engine, at: clock.now() });

    const [, tick] = useReducer((x: number) => x + 1, 0);
    useEffect(() => {
        if (since.at === 0) return;
        const interval = setInterval(tick, 30);
        const stop = setTimeout(() => clearInterval(interval), HANDOVER_MS + 60);
        return () => { clearInterval(interval); clearTimeout(stop); };
    }, [since]);

    const t = since.at === 0 ? 1 : Math.min(1, Math.max(0, (clock.now() - since.at) / HANDOVER_MS));
    return engine ? 1 - t : t;
};

/** One of the two player decks. Stacked by DeckStage; only the current deck is interactive. */
export default function DeckPlayer({ video, role, transition, scheduled, isDJ, roomId, playerRef, engine, hideVideo, transportOnly, serverAudio, duck, width, height }: Props) {
    // Wake up when a scheduled start arrives, and when the DJ takes back control of it
    useRerenderAt([video.startedAt, scheduled ? video.startedAt + 1500 : null]);

    const { onReady, onChangeState, onPlayerError } = useSyncPlayer(video, isDJ, roomId, {
        role,
        scheduled,
        playerRef,
        followerOnly: engine,
        covered: transportOnly
    });

    const gain = useDeckGain(role, transition);
    const youtubeLevel = useHandoverLevel(engine);
    const listener = listenerLevel(useListenerVolume());
    const loaded = useTrackAudioLoaded(video.videoId);
    const [mounted, setMounted] = useState(false);
    const standIn = serverAudio && needsStandIn({ mounted, role, loaded, engine, level: youtubeLevel });
    if (standIn !== mounted) setMounted(standIn);

    const pending = role === 'current' && SyncManager.isPending(video);
    const shouldPause = role === 'preload' || role === 'idle' || pending;

    // What the player itself is told: held paused while waiting or parked
    const playerVideo = useMemo<RoomVideoState>(
        () => (shouldPause && !video.paused ? { ...video, paused: true } : video),
        [video, shouldPause]
    );

    // The DJ drives their current deck by hand — except while a mixed-in
    // track is still spinning up, which we start for them.
    // In engine mode the player is a follower like a listener's.
    const controlled = engine || transportOnly || !isDJ || role !== 'current' || pending
        || (scheduled && clock.now() < video.startedAt + 1500);

    const isCurrent = role === 'current';
    // Who can touch the picture: on the web the current deck (YouTube's own
    // controls, the join overlay); on phones only the DJ driving it by hand.
    // On a held deck a double-tap seek or a 2× hold would only move this
    // phone's picture, which the room never hears of
    const touchable = isCurrent && !engine && (Platform.OS === 'web' || !controlled);
    // Visual crossfade follows the blend: the incoming video fades in on top
    // while the outgoing one fades out (so YouTube's end screen, shown when the
    // outgoing video runs out, is never visible)
    const opacity = isCurrent ? (transition ? Math.max(0.05, gain) : 1) : role === 'outgoing' ? gain : 0;

    return (
        <View
            /* In engine mode the player's own controls don't drive the room
               (the transport bar does), so they aren't clickable either */
            pointerEvents={touchable ? 'auto' : 'none'}
            style={{
                position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
                alignItems: 'center',
                justifyContent: 'center',
                opacity,
                zIndex: isCurrent ? 2 : 1
            }}
        >
            {serverAudio && !standIn ? <AudioCover video={video} /> : <MusicPlayer
                videoState={playerVideo}
                isDJ={isDJ}
                controlled={controlled}
                volume={gain * duck * youtubeLevel * listener * 100}
                allowJoinOverlay={isCurrent && !engine}
                hideVideo={hideVideo}
                nativeControls={!transportOnly}
                playerRef={playerRef}
                width={width}
                height={height}
                onReady={onReady}
                onChangeState={onChangeState}
                onPlayerError={onPlayerError}
            />}
        </View>
    );
}
