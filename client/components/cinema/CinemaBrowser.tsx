import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Modal, Platform, ScrollView, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
    CinemaEpisode, CinemaMeta, CinemaPlayRequest, CinemaResult, CinemaStream, CinemaType, Compatibility, WatchlistItem, cinemaApi, formatBytes,
    watchlistApi
} from '../../services/cinema';

interface Props {
    visible: boolean;
    /** The DJ can play right away; everyone can queue. */
    isDJ: boolean;
    /** Guests have no watchlist: their account expires. */
    isGuest: boolean;
    onClose: () => void;
    onPlay: (req: CinemaPlayRequest) => void;
    onQueue: (req: CinemaPlayRequest) => void;
}

const COMPAT: Record<Compatibility, { label: string; color: string }> = {
    good: { label: 'Plays everywhere', color: '#22C55E' },
    partial: { label: 'MKV · Chrome / Firefox / Android', color: '#EAB308' },
    poor: { label: 'HEVC · may not play in browsers', color: '#F87171' },
    unknown: { label: 'Unknown format', color: '#9CA3AF' },
};

const Chip = ({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) => (
    <TouchableOpacity
        onPress={onPress}
        className={`px-3 py-1.5 rounded-full mr-2 mb-2 border ${active ? 'bg-primary border-primary' : 'bg-gray-800 border-gray-700'}`}
    >
        <Text className={`text-xs font-bold ${active ? 'text-white' : 'text-gray-300'}`}>{label}</Text>
    </TouchableOpacity>
);

const episodeTag = (season: number, episode: number) => `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`;

/** A request's title as the room shows it. */
const titleOf = (r: CinemaPlayRequest) =>
    r.season != null && r.episode != null ? `${r.title} ${episodeTag(r.season, r.episode)}` : r.title;

const sameStream = (a: CinemaPlayRequest, b: CinemaPlayRequest) =>
    a.stream.infoHash === b.stream.infoHash && (a.stream.fileIdx ?? null) === (b.stream.fileIdx ?? null)
    && (a.season ?? null) === (b.season ?? null) && (a.episode ?? null) === (b.episode ?? null);

/**
 * Cinema mode picker: search movies / series (Cinemeta or TMDB), pick an
 * episode, then a torrent stream from torrentio to play (DJ) or queue (anyone).
 * Streams can be kept on a personal watchlist, the "My list" tab.
 */
export default function CinemaBrowser({ visible, isDJ, isGuest, onClose, onPlay, onQueue }: Props) {
    const { width } = useWindowDimensions();
    const columns = width > 900 ? 6 : width > 600 ? 4 : 3;

    const [type, setType] = useState<CinemaType>('movie');
    const [query, setQuery] = useState('');
    const [listOpen, setListOpen] = useState(false);
    const [results, setResults] = useState<CinemaResult[]>([]);
    const [searching, setSearching] = useState(false);
    const [searchError, setSearchError] = useState<string | null>(null);

    const [selected, setSelected] = useState<CinemaResult | null>(null);
    const [seasonChoice, setSeasonChoice] = useState<number | null>(null);
    const [episode, setEpisode] = useState<CinemaEpisode | null>(null);

    // Loaded details / streams, tagged with what they were loaded for, so a
    // new selection reads as "loading" without resetting state in an effect
    const [metaState, setMetaState] = useState<{ for: string; meta?: CinemaMeta; error?: string } | null>(null);
    const [streamsState, setStreamsState] = useState<{ for: string; streams?: CinemaStream[]; error?: string } | null>(null);
    const [friendlyOnly, setFriendlyOnly] = useState(Platform.OS === 'web');

    // Ignore responses from searches that were superseded
    const searchSeq = useRef(0);

    const runSearch = async (q: string, t: CinemaType) => {
        const seq = ++searchSeq.current;
        setSearching(true);
        setSearchError(null);
        try {
            const r = await cinemaApi.search(t, q);
            if (seq === searchSeq.current) setResults(r);
        } catch (e: any) {
            if (seq === searchSeq.current) setSearchError(e?.message || 'Search failed');
        } finally {
            if (seq === searchSeq.current) setSearching(false);
        }
    };

    // Popular titles when opened / when the type changes; debounced search as you type
    useEffect(() => {
        if (!visible) return;
        const id = setTimeout(() => runSearch(query.trim(), type), query.trim() ? 400 : 0);
        return () => clearTimeout(id);
    }, [visible, type, query]);

    const selectTitle = (r: CinemaResult | null) => {
        setSelected(r);
        setSeasonChoice(null);
        setEpisode(null);
    };

    // Details for the selected title
    const selectedKey = selected ? `${selected.type}:${selected.id}` : null;
    useEffect(() => {
        if (!selected || !selectedKey) return;
        let alive = true;
        cinemaApi.meta(selected.type, selected.id)
            .then(m => alive && setMetaState({ for: selectedKey, meta: m }))
            .catch(e => alive && setMetaState({ for: selectedKey, error: e?.message || 'Could not load details' }));
        return () => { alive = false; };
    }, [selected, selectedKey]);
    const current = metaState && metaState.for === selectedKey ? metaState : null;
    const meta = current?.meta ?? null;
    const metaError = current?.error ?? null;

    // Streams for the movie, or for the chosen episode
    const streamId = meta ? (meta.type === 'movie' ? meta.id : episode?.id ?? null) : null;
    useEffect(() => {
        if (!meta || !streamId) return;
        let alive = true;
        cinemaApi.streams(meta.type, streamId)
            .then(s => alive && setStreamsState({ for: streamId, streams: s }))
            .catch(e => alive && setStreamsState({ for: streamId, error: e?.message || 'Could not load streams' }));
        return () => { alive = false; };
    }, [meta, streamId]);
    const streamsCurrent = streamsState && streamsState.for === streamId ? streamsState : null;
    const streams = streamsCurrent?.streams ?? null;
    const streamsError = streamsCurrent?.error ?? null;
    const streamsLoading = !!streamId && !streamsCurrent;

    const seasons = useMemo(
        () => (meta ? [...new Set(meta.videos.map(v => v.season))].sort((a, b) => (a || 999) - (b || 999)) : []),
        [meta]
    );
    // Default to the first real season (specials, season 0, sort last)
    const season = seasonChoice ?? seasons[0] ?? null;
    const episodes = useMemo(() => (meta ? meta.videos.filter(v => v.season === season) : []), [meta, season]);
    const shownStreams = (streams || []).filter(s => !friendlyOnly || s.compatibility === 'good' || s.compatibility === 'partial');

    const back = () => {
        if (episode) setEpisode(null);
        else selectTitle(null);
    };

    // Brief "Queued ✓" confirmation (the picker stays open to queue more)
    const [queued, setQueued] = useState<string | null>(null);
    useEffect(() => {
        if (!queued) return;
        const id = setTimeout(() => setQueued(null), 2500);
        return () => clearTimeout(id);
    }, [queued]);

    // The viewer's own list; null until loaded
    const [watchlist, setWatchlist] = useState<WatchlistItem[] | null>(null);
    const [watchlistError, setWatchlistError] = useState<string | null>(null);
    useEffect(() => {
        if (!visible || isGuest) return;
        let alive = true;
        watchlistApi.list()
            .then(items => alive && setWatchlist(items))
            .catch(e => alive && setWatchlistError(e?.message || 'Could not load your list'));
        return () => { alive = false; };
    }, [visible, isGuest]);

    const toggleSaved = async (req: CinemaPlayRequest) => {
        const saved = watchlist?.find(w => sameStream(w, req));
        setWatchlistError(null);
        try {
            if (saved) {
                await watchlistApi.remove(saved.id);
                setWatchlist(list => (list || []).filter(w => w.id !== saved.id));
            } else {
                const item = await watchlistApi.add(req);
                setWatchlist(list => [item, ...(list || []).filter(w => w.id !== item.id)]);
            }
        } catch (e: any) {
            setWatchlistError(e?.message || 'Could not change your list');
        }
    };

    const requestFor = (s: CinemaStream): CinemaPlayRequest | null => {
        if (!meta) return null;
        return {
            title: meta.name,
            type: meta.type,
            imdbId: meta.id,
            season: episode?.season,
            episode: episode?.episode,
            poster: meta.poster,
            background: meta.background,
            stream: { infoHash: s.infoHash, fileIdx: s.fileIdx, sources: s.sources, filename: s.filename, quality: s.quality },
        };
    };

    const queue = (req: CinemaPlayRequest) => {
        onQueue(req);
        setQueued(titleOf(req));
    };

    /** The buttons at the end of a stream's row: keep, queue and (DJ) play. */
    const renderActions = (req: CinemaPlayRequest) => {
        const saved = !!watchlist?.some(w => sameStream(w, req));
        return (
            <>
                {!isGuest && (
                    <TouchableOpacity
                        onPress={() => toggleSaved(req)}
                        accessibilityLabel={saved ? 'Remove from my list' : 'Add to my list'}
                        className="bg-gray-700 w-8 h-8 rounded-full items-center justify-center mr-2"
                    >
                        <Ionicons name={saved ? 'bookmark' : 'bookmark-outline'} size={15} color={saved ? '#E11D48' : 'white'} />
                    </TouchableOpacity>
                )}
                <TouchableOpacity
                    onPress={() => queue(req)}
                    accessibilityLabel="Add to queue"
                    className="bg-gray-700 w-8 h-8 rounded-full items-center justify-center"
                >
                    <Ionicons name="add" size={18} color="white" />
                </TouchableOpacity>
                {isDJ && (
                    <TouchableOpacity
                        onPress={() => onPlay(req)}
                        accessibilityLabel="Play now"
                        className="bg-primary w-8 h-8 rounded-full items-center justify-center ml-2"
                    >
                        <Ionicons name="play" size={15} color="white" />
                    </TouchableOpacity>
                )}
            </>
        );
    };

    const renderWatchlist = () => {
        if (isGuest) return <Text className="text-gray-500 italic">Sign up to keep a list of streams to watch.</Text>;
        if (!watchlist) return watchlistError ? null : <ActivityIndicator color="#E11D48" className="mt-8" />;
        if (!watchlist.length) {
            return <Text className="text-gray-500 italic">Nothing here yet. Tap the bookmark next to a stream to keep it.</Text>;
        }
        return watchlist.map(w => (
            <TouchableOpacity
                key={w.id}
                onPress={() => (isDJ ? onPlay(w) : queue(w))}
                className="flex-row items-center bg-gray-900 border border-gray-800 rounded-xl px-3 py-2.5 mb-2"
            >
                {w.poster ? (
                    <Image source={{ uri: w.poster }} style={{ width: 40, aspectRatio: 2 / 3, borderRadius: 4, backgroundColor: '#222' }} />
                ) : (
                    <View style={{ width: 40, aspectRatio: 2 / 3, borderRadius: 4 }} className="bg-gray-800 items-center justify-center">
                        <Ionicons name="film-outline" size={16} color="#555" />
                    </View>
                )}
                <View className="flex-1 mx-3">
                    <Text className="text-white text-sm font-medium" numberOfLines={1}>{titleOf(w)}</Text>
                    <Text className="text-gray-400 text-[11px] mt-0.5" numberOfLines={2}>
                        {[w.stream.quality, w.stream.filename].filter(Boolean).join('  ·  ')}
                    </Text>
                </View>
                {renderActions(w)}
            </TouchableOpacity>
        ));
    };

    const renderGrid = () => (
        <View className="flex-row flex-wrap -mx-1">
            {results.map(r => (
                <TouchableOpacity key={r.id} onPress={() => selectTitle(r)} style={{ width: `${100 / columns}%` }} className="p-1">
                    {r.poster ? (
                        <Image source={{ uri: r.poster }} style={{ width: '100%', aspectRatio: 2 / 3, borderRadius: 8, backgroundColor: '#222' }} />
                    ) : (
                        <View style={{ width: '100%', aspectRatio: 2 / 3, borderRadius: 8 }} className="bg-gray-800 items-center justify-center">
                            <Ionicons name="film-outline" size={28} color="#555" />
                        </View>
                    )}
                    <Text className="text-white text-xs mt-1 font-medium" numberOfLines={1}>{r.name}</Text>
                    <Text className="text-gray-500 text-[10px]">{[r.year, r.rating && `★ ${r.rating}`].filter(Boolean).join('  ')}</Text>
                </TouchableOpacity>
            ))}
        </View>
    );

    const renderStreams = () => (
        <View className="mt-4">
            <View className="flex-row items-center justify-between mb-2">
                <Text className="text-gray-300 font-bold">
                    Streams{streams ? ` (${shownStreams.length}${friendlyOnly && shownStreams.length !== streams.length ? ` of ${streams.length}` : ''})` : ''}
                </Text>
                <Chip label="Browser-friendly only" active={friendlyOnly} onPress={() => setFriendlyOnly(!friendlyOnly)} />
            </View>
            {streamsLoading && <ActivityIndicator color="#E11D48" className="my-4" />}
            {streamsError && <Text className="text-red-400 text-sm">{streamsError}</Text>}
            {streams && shownStreams.length === 0 && (
                <Text className="text-gray-500 text-sm italic">
                    {streams.length ? 'No browser-friendly streams — turn the filter off to see all.' : 'No streams found for this title.'}
                </Text>
            )}
            {shownStreams.map(s => {
                const compat = COMPAT[s.compatibility];
                const req = requestFor(s);
                return req && (
                    <TouchableOpacity
                        key={`${s.infoHash}-${s.fileIdx}`}
                        onPress={() => (isDJ ? onPlay(req) : queue(req))}
                        className="flex-row items-center bg-gray-900 border border-gray-800 rounded-xl px-3 py-2.5 mb-2"
                    >
                        <View className="bg-gray-800 rounded-md px-2 py-1 mr-3" style={{ minWidth: 56 }}>
                            <Text className="text-white text-[11px] font-bold text-center" numberOfLines={2}>{s.quality || '—'}</Text>
                        </View>
                        <View className="flex-1 mr-2">
                            <Text className="text-white text-xs" numberOfLines={2}>{s.name}</Text>
                            <View className="flex-row items-center mt-1 flex-wrap">
                                <Text className="text-gray-400 text-[11px] mr-3">👤 {s.seeders ?? '?'}</Text>
                                <Text className="text-gray-400 text-[11px] mr-3">{formatBytes(s.size)}</Text>
                                {s.source && <Text className="text-gray-500 text-[11px] mr-3">{s.source}</Text>}
                                <Text className="text-[11px]" style={{ color: compat.color }}>● {compat.label}</Text>
                            </View>
                        </View>
                        {renderActions(req)}
                    </TouchableOpacity>
                );
            })}
        </View>
    );

    const renderDetail = () => {
        if (metaError) return <Text className="text-red-400 mt-4">{metaError}</Text>;
        if (!meta) return <ActivityIndicator color="#E11D48" className="mt-8" />;
        return (
            <View>
                <View className="flex-row">
                    {meta.poster && <Image source={{ uri: meta.poster }} style={{ width: 110, aspectRatio: 2 / 3, borderRadius: 8 }} />}
                    <View className="flex-1 ml-4">
                        <Text className="text-white text-xl font-bold">{meta.name}</Text>
                        <Text className="text-gray-400 text-xs mt-1">
                            {[meta.year, meta.runtime, meta.rating && `★ ${meta.rating}`, meta.genres.slice(0, 3).join(', ')].filter(Boolean).join('  ·  ')}
                        </Text>
                        {meta.description && <Text className="text-gray-300 text-sm mt-2" numberOfLines={5}>{meta.description}</Text>}
                        {meta.cast.length > 0 && <Text className="text-gray-500 text-xs mt-2" numberOfLines={1}>{meta.cast.join(', ')}</Text>}
                    </View>
                </View>

                {meta.type === 'series' && !episode && (
                    <View className="mt-4">
                        <View className="flex-row flex-wrap">
                            {seasons.map(s => (
                                <Chip key={s} label={s === 0 ? 'Specials' : `Season ${s}`} active={s === season} onPress={() => setSeasonChoice(s)} />
                            ))}
                        </View>
                        {episodes.map(ep => (
                            <TouchableOpacity
                                key={ep.id}
                                onPress={() => setEpisode(ep)}
                                className="flex-row items-center py-2 border-b border-gray-800"
                            >
                                {ep.thumbnail ? (
                                    <Image source={{ uri: ep.thumbnail }} style={{ width: 96, aspectRatio: 16 / 9, borderRadius: 6, backgroundColor: '#222' }} />
                                ) : (
                                    <View style={{ width: 96, aspectRatio: 16 / 9, borderRadius: 6 }} className="bg-gray-800" />
                                )}
                                <View className="flex-1 ml-3">
                                    <Text className="text-white text-sm" numberOfLines={1}>{ep.episode}. {ep.title}</Text>
                                    {ep.overview && <Text className="text-gray-500 text-xs" numberOfLines={2}>{ep.overview}</Text>}
                                </View>
                                <Ionicons name="chevron-forward" size={16} color="#666" />
                            </TouchableOpacity>
                        ))}
                    </View>
                )}

                {meta.type === 'series' && episode && (
                    <Text className="text-white font-bold mt-4">
                        {episodeTag(episode.season, episode.episode)} · {episode.title}
                    </Text>
                )}

                {streamId && renderStreams()}
            </View>
        );
    };

    return (
        <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
            <View className="flex-1 bg-black/70 items-center justify-end" style={Platform.OS === 'web' ? { justifyContent: 'center' } : undefined}>
                <View
                    className="bg-dark w-full rounded-t-2xl border border-gray-800"
                    style={{ maxWidth: 960, height: Platform.OS === 'web' ? '90%' : '92%', ...(Platform.OS === 'web' ? { borderRadius: 16 } : {}) }}
                >
                    {/* Header */}
                    <View className="flex-row items-center px-4 pt-4 pb-3 border-b border-gray-800">
                        {selected ? (
                            <TouchableOpacity onPress={back} className="p-1 mr-2" accessibilityLabel="Back">
                                <Ionicons name="arrow-back" size={20} color="white" />
                            </TouchableOpacity>
                        ) : (
                            <Ionicons name="film" size={20} color="#E11D48" style={{ marginRight: 8 }} />
                        )}
                        <Text className="text-white font-bold text-lg flex-1">Cinema</Text>
                        <TouchableOpacity onPress={onClose} className="p-1" accessibilityLabel="Close">
                            <Ionicons name="close" size={22} color="#9CA3AF" />
                        </TouchableOpacity>
                    </View>

                    {!selected && (
                        <View className="px-4 pt-3">
                            <View className="flex-row mb-2">
                                <Chip label="Movies" active={!listOpen && type === 'movie'} onPress={() => { setType('movie'); setListOpen(false); }} />
                                <Chip label="Series" active={!listOpen && type === 'series'} onPress={() => { setType('series'); setListOpen(false); }} />
                                <Chip label="My list" active={listOpen} onPress={() => setListOpen(true)} />
                            </View>
                            {!listOpen && (
                                <>
                                    <TextInput
                                        className={`bg-surface text-white p-3 rounded-xl border border-gray-700 ${Platform.OS === 'web' ? 'outline-none' : ''}`}
                                        placeholder={type === 'movie' ? 'Search movies' : 'Search series'}
                                        placeholderTextColor="#666"
                                        value={query}
                                        onChangeText={setQuery}
                                        autoCapitalize="none"
                                        autoFocus={Platform.OS === 'web'}
                                    />
                                    <Text className="text-gray-500 text-xs mt-2 mb-1">{query.trim() ? 'Results' : 'Popular right now'}</Text>
                                </>
                            )}
                        </View>
                    )}

                    <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingTop: 8 }}>
                        {watchlistError && <Text className="text-red-400 text-sm mb-2">{watchlistError}</Text>}
                        {selected ? renderDetail() : listOpen ? renderWatchlist() : (
                            <>
                                {searching && results.length === 0 && <ActivityIndicator color="#E11D48" className="mt-8" />}
                                {searchError && <Text className="text-red-400">{searchError}</Text>}
                                {!searching && !searchError && results.length === 0 && (
                                    <Text className="text-gray-500 italic">Nothing found.</Text>
                                )}
                                {renderGrid()}
                            </>
                        )}
                    </ScrollView>

                    {queued && (
                        <View className="mx-4 mb-2 bg-green-900/60 border border-green-700 rounded-lg px-3 py-2 flex-row items-center">
                            <Ionicons name="checkmark-circle" size={16} color="#4ADE80" />
                            <Text className="text-green-200 text-xs ml-2 flex-1" numberOfLines={1}>Queued: {queued}</Text>
                        </View>
                    )}
                    <Text className="text-gray-600 text-[10px] px-4 pb-3 pt-1 text-center">
                        Streams come from public torrents. Only watch content you have the right to.
                    </Text>
                </View>
            </View>
        </Modal>
    );
}
