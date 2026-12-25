'use no memo';
// Opted out of the React Compiler: the time readout is computed from the
// shared clock during render and advanced by a timer.

import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import CinemaPlayer from './CinemaPlayer';
import SubtitleMenu from './SubtitleMenu';
import FullscreenChat from '../chat/FullscreenChat';
import { useFullscreenFrame } from '../../hooks/use-fullscreen-frame';
import VolumeControl from '../VolumeControl';
import { getListenerVolume, ListenerVolume, useListenerVolume } from '../../systems/audio/listenerVolume';
import type { CinemaPlayerHandle } from './types';
import { RoomVideoState, SyncManager } from '../../systems/sync/SyncManager';
import { useCinemaSync } from '../../systems/cinema/useCinemaSync';
import { CinemaInfo, cinemaApi, formatBytes, streamUrl, TorrentStats } from '../../services/cinema';
import { socket } from '../../services/socket';
import { autoPick, shiftVtt, SubtitleOption } from '../../systems/cinema/subtitles';
import { videoHeight } from '../../systems/room/videoSize';

// The viewer's subtitle language, so the next film / episode picks it up
let preferredLang: string | null = null;

interface Props {
    video: RoomVideoState & { cinema: CinemaInfo };
    isDJ: boolean;
    roomId: string;
    /** The phone is sideways: the film fills the screen. */
    fullscreen?: boolean;
    /** Theater mode: the video grows with the column, up to most of the window height. */
    large?: boolean;
}

const formatTime = (s: number | null): string => {
    if (s === null || !Number.isFinite(s)) return '–:––';
    const total = Math.max(0, Math.floor(s));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const sec = String(total % 60).padStart(2, '0');
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

/**
 * Cinema mode screen: the torrent stream in a synced video player, with a
 * small control row. The DJ drives the room with the player's own controls;
 * everyone else follows. Volume and subtitles are each viewer's own.
 * Mounted per film (keyed by videoId), so its state starts fresh.
 */
export default function CinemaStage({ video, isDJ, roomId, fullscreen = false, large }: Props) {
    const { height: windowHeight } = useWindowDimensions();
    const playerRef = useRef<CinemaPlayerHandle | null>(null);
    const { frameRef, fullscreen: filled, webFullscreen, canToggle, toggle, awake, listeners } = useFullscreenFrame(fullscreen);
    const { ready, needsTap, stalled, onReady: onSyncReady, onEvent, tapToJoin } = useCinemaSync(video, isDJ, roomId, playerRef);
    // Player errors, keyed by stream so a new stream starts clean
    const [errorState, setErrorState] = useState<{ videoId: string; message: string } | null>(null);
    const error = errorState?.videoId === video.videoId ? errorState.message : null;
    const setError = (message: string) => setErrorState({ videoId: video.videoId, message });
    const [stats, setStats] = useState<TorrentStats | null>(null);
    const info = video.cinema;

    // Swarm stats every few seconds (peers, download speed)
    useEffect(() => {
        let alive = true;
        const load = () => cinemaApi.stats(info.infoHash).then(s => alive && setStats(s)).catch(() => alive && setStats(null));
        load();
        const id = setInterval(load, 4000);
        return () => { alive = false; clearInterval(id); };
    }, [info.infoHash]);

    // Advance the time readout; the duration is read off the player
    const [duration, setDuration] = useState<number | null>(null);
    const [, setTick] = useState(0);
    useEffect(() => {
        const id = setInterval(() => {
            setDuration(playerRef.current?.duration() ?? null);
            setTick(x => x + 1);
        }, 500);
        return () => clearInterval(id);
    }, []);

    const position = SyncManager.getExpectedTime(video);

    // --- Volume (this viewer only) ---
    const applyVolume = ({ volume, muted }: ListenerVolume) => {
        playerRef.current?.setVolume(volume);
        playerRef.current?.setMuted(muted);
    };
    const listenerVolume = useListenerVolume();
    useEffect(() => {
        applyVolume(listenerVolume);
    }, [listenerVolume]);

    // --- Subtitles (this viewer only) ---
    const [subtitleOptions, setSubtitleOptions] = useState<SubtitleOption[] | null>(null);
    const [subtitleError, setSubtitleError] = useState<string | null>(null);
    const [subtitle, setSubtitle] = useState<{ id: string; vtt: string } | null>(null);
    const [loadingSubtitle, setLoadingSubtitle] = useState<string | null>(null);
    const [subtitleOffset, setSubtitleOffset] = useState(0);
    const [subtitleMenu, setSubtitleMenu] = useState(false);
    const subtitleRequest = useRef(0);
    const listRequested = useRef(false);

    const loadSubtitleList = () => {
        if (listRequested.current) return;
        listRequested.current = true;
        cinemaApi.subtitles(info)
            .then(options => {
                setSubtitleOptions(options);
                const pick = autoPick(options, preferredLang);
                if (pick) selectSubtitle(pick, false);
            })
            .catch(e => {
                listRequested.current = false;
                setSubtitleOptions([]);
                setSubtitleError(e?.message || "Couldn't look up subtitles");
            });
    };

    const selectSubtitle = (option: SubtitleOption | null, remember = true) => {
        const request = ++subtitleRequest.current;
        if (remember) preferredLang = option?.lang ?? null;
        if (!option) {
            setSubtitle(null);
            setLoadingSubtitle(null);
            return;
        }
        setLoadingSubtitle(option.id);
        setSubtitleError(null);
        cinemaApi.subtitleVtt(option)
            .then(vtt => { if (request === subtitleRequest.current) setSubtitle({ id: option.id, vtt }); })
            .catch(e => { if (request === subtitleRequest.current) setSubtitleError(e?.message || "Couldn't load that subtitle"); })
            .finally(() => { if (request === subtitleRequest.current) setLoadingSubtitle(null); });
    };

    // Look up subtitles straight away when the viewer already has a language
    useEffect(() => {
        if (preferredLang) loadSubtitleList();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const shownVtt = subtitle ? shiftVtt(subtitle.vtt, subtitleOffset) : null;
    useEffect(() => {
        playerRef.current?.setSubtitle(shownVtt);
    }, [shownVtt]);

    // A (re)loaded player starts with the viewer's own volume and subtitles
    const onReady = () => {
        applyVolume(getListenerVolume());
        playerRef.current?.setSubtitle(shownVtt);
        onSyncReady();
    };

    const openSubtitles = () => {
        loadSubtitleList();
        setSubtitleMenu(true);
    };

    const stop = () => socket.emit('cinema_stop', { roomId });

    return (
        <View>
            <View
                ref={frameRef}
                {...listeners}
                className={filled ? "w-full bg-black overflow-hidden" : "w-full aspect-video bg-black rounded-2xl overflow-hidden border border-gray-800"}
                // An unbounded width gives the largest 16:9 frame the window height allows
                style={fullscreen ? { height: windowHeight }
                    : large ? { maxWidth: videoHeight(Infinity, windowHeight, 'large') * 16 / 9, alignSelf: 'center' } : undefined}
            >
                <CinemaPlayer
                    key={video.videoId}
                    ref={playerRef}
                    src={streamUrl(info)}
                    poster={info.background || info.poster}
                    controls={isDJ}
                    onReady={onReady}
                    onEvent={onEvent}
                    onError={setError}
                />

                {!ready && !error && (
                    <View pointerEvents="none" className="absolute inset-0 items-center justify-center bg-black/60">
                        <ActivityIndicator color="#E11D48" size="large" />
                        <Text className="text-gray-300 mt-3 text-sm">Buffering from the swarm…</Text>
                        {stats && (
                            <Text className="text-gray-500 mt-1 text-xs">
                                {stats.peers} peers · {formatBytes(stats.downloadSpeed)}/s
                            </Text>
                        )}
                    </View>
                )}

                {stalled && (
                    <View pointerEvents="none" className="absolute top-3 left-3 bg-black/70 px-3 py-1 rounded-full flex-row items-center">
                        <ActivityIndicator color="#E11D48" size="small" />
                        <Text className="text-gray-200 text-xs ml-2">Buffering — paused for everyone</Text>
                    </View>
                )}

                {needsTap && !error && (
                    <TouchableOpacity
                        onPress={tapToJoin}
                        className="absolute inset-0 items-center justify-center bg-black/70"
                        // Over the full-screen layer that waits for a tap
                        style={{ zIndex: 5 }}
                    >
                        <View className="bg-primary px-6 py-3 rounded-full flex-row items-center">
                            <Ionicons name="play" size={18} color="white" />
                            <Text className="text-white font-bold text-base ml-2">Tap to watch</Text>
                        </View>
                    </TouchableOpacity>
                )}

                {error && (
                    <View className="absolute inset-0 items-center justify-center bg-black/85 px-6">
                        <Ionicons name="alert-circle" size={36} color="#F87171" />
                        <Text className="text-gray-200 text-center mt-2">{error}</Text>
                        {isDJ && (
                            <TouchableOpacity onPress={stop} className="mt-4 bg-gray-800 px-4 py-2 rounded-full">
                                <Text className="text-white text-xs font-bold">Stop and pick another stream</Text>
                            </TouchableOpacity>
                        )}
                    </View>
                )}
                {filled && <FullscreenChat roomId={roomId} awake={awake} onExit={webFullscreen ? toggle : undefined} />}
            </View>

            <View className="flex-row items-center mt-2 px-1" style={fullscreen ? { display: 'none' } : undefined}>
                {!isDJ && (
                    <View className="flex-row items-center mr-2">
                        <Ionicons name={video.paused ? 'pause' : 'play'} size={14} color="#9CA3AF" />
                    </View>
                )}
                <Text className="text-gray-400 text-xs" style={{ fontVariant: ['tabular-nums'] }}>
                    {formatTime(position)} / {formatTime(duration)}
                </Text>
                <Text className="text-gray-600 text-xs ml-3 flex-1" numberOfLines={1}>
                    {[
                        info.quality,
                        formatBytes(info.size),
                        stats ? `${stats.peers} peers · ${formatBytes(stats.downloadSpeed)}/s` : null,
                    ].filter(Boolean).join('  ·  ')}
                </Text>
                <VolumeControl />
                <TouchableOpacity onPress={openSubtitles} accessibilityLabel="Subtitles" className="p-2">
                    <Ionicons name={subtitle ? 'chatbox-ellipses' : 'chatbox-ellipses-outline'} size={16} color={subtitle ? '#E11D48' : '#ccc'} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => (canToggle ? toggle() : playerRef.current?.fullscreen())} accessibilityLabel="Fullscreen" className="p-2">
                    <Ionicons name="expand" size={16} color="#ccc" />
                </TouchableOpacity>
                {isDJ && (
                    <TouchableOpacity onPress={stop} className="flex-row items-center bg-gray-800 px-3 py-1 rounded-full ml-1">
                        <Ionicons name="stop" size={12} color="#ccc" />
                        <Text className="text-gray-300 text-xs ml-1 font-bold">End</Text>
                    </TouchableOpacity>
                )}
            </View>
            {subtitleMenu && (
                <SubtitleMenu
                    options={subtitleOptions}
                    error={subtitleError}
                    selectedId={subtitle?.id ?? null}
                    loadingId={loadingSubtitle}
                    offset={subtitleOffset}
                    preferredLang={preferredLang}
                    onSelect={selectSubtitle}
                    onOffset={setSubtitleOffset}
                    onClose={() => setSubtitleMenu(false)}
                />
            )}
            {isDJ && video.paused && ready && !error && (
                <Text className="text-gray-500 text-xs px-1 mt-1">
                    Paused for everyone — press play on the video when the room is ready.
                </Text>
            )}
        </View>
    );
}
