import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { GifCategory, GifResult, gifs, GifsUnavailableError } from '../../services/gifs';

interface Props {
    /** A GIF was picked; `query` is the search that found it ('' from trending). */
    onSelect: (gif: GifResult, query: string) => void;
    height?: number;
    autoFocus?: boolean;
}

const GAP = 6;
const SEARCH_DEBOUNCE_MS = 350;
const TRENDING = '__trending__';

/**
 * Discord-style GIF picker backed by KLIPY (through the server proxy):
 * categories (plus Trending) until you search, then a two-column masonry of
 * results with infinite scroll. "Search KLIPY" is KLIPY's required placeholder.
 */
export default function GifPicker({ onSelect, height = 380, autoFocus }: Props) {
    const [input, setInput] = useState('');
    /** What's shown: null = categories, TRENDING, or a search query. */
    const [source, setSource] = useState<string | null>(null);
    const [categories, setCategories] = useState<GifCategory[] | null>(null);
    const [results, setResults] = useState<GifResult[]>([]);
    const [page, setPage] = useState(1);
    const [hasNext, setHasNext] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [unavailable, setUnavailable] = useState(false);
    const [width, setWidth] = useState(0);
    const request = useRef(0);

    // Categories (+ a Trending tile) for the empty state
    useEffect(() => {
        gifs.categories()
            .then(setCategories)
            .catch(e => {
                if (e instanceof GifsUnavailableError) setUnavailable(true);
                else setCategories([]);
            });
    }, []);

    const load = useCallback(async (what: string, nextPage: number) => {
        const id = ++request.current;
        setLoading(true);
        setError(null);
        try {
            const res = what === TRENDING ? await gifs.trending(nextPage) : await gifs.search(what, nextPage);
            if (id !== request.current) return; // a newer search took over
            setResults(prev => (nextPage === 1 ? res.gifs : [...prev, ...res.gifs.filter(g => !prev.some(p => p.slug === g.slug))]));
            setPage(res.page);
            setHasNext(res.hasNext);
        } catch (e: any) {
            if (id !== request.current) return;
            if (e instanceof GifsUnavailableError) setUnavailable(true);
            else setError(e?.message || 'Could not load GIFs');
        } finally {
            if (id === request.current) setLoading(false);
        }
    }, []);

    const show = useCallback((what: string | null) => {
        setSource(what);
        setResults([]);
        setHasNext(false);
        if (what) load(what, 1);
    }, [load]);

    // Search as you type (debounced)
    useEffect(() => {
        const q = input.trim();
        if (!q) return;
        const t = setTimeout(() => show(q), SEARCH_DEBOUNCE_MS);
        return () => clearTimeout(t);
    }, [input, show]);

    // Clearing the box goes back to categories (Trending stays put)
    const onInput = (text: string) => {
        setInput(text);
        if (!text.trim() && source && source !== TRENDING) show(null);
    };

    const loadMore = () => {
        if (source && hasNext && !loading) load(source, page + 1);
    };

    // Two-column masonry: each GIF goes into the shorter column
    const colWidth = Math.max(60, (width - GAP * 3) / 2);
    const columns: GifResult[][] = [[], []];
    const heights = [0, 0];
    for (const g of results) {
        const h = colWidth * (g.previewHeight / g.previewWidth);
        const c = heights[0] <= heights[1] ? 0 : 1;
        columns[c].push(g);
        heights[c] += h + GAP;
    }

    const searchBar = (
        <View className="flex-row items-center bg-[#111214] rounded-lg mx-2 mt-2 px-2">
            {source ? (
                <TouchableOpacity onPress={() => { setInput(''); show(null); }} accessibilityLabel="Back to categories">
                    <Ionicons name="arrow-back" size={16} color="#B5BAC1" />
                </TouchableOpacity>
            ) : (
                <Ionicons name="search" size={14} color="#8A8F98" />
            )}
            <TextInput
                value={input}
                onChangeText={onInput}
                placeholder="Search KLIPY"
                placeholderTextColor="#6B7280"
                autoFocus={autoFocus}
                className={`flex-1 text-white text-sm py-2 px-2 ${Platform.OS === 'web' ? 'outline-none' : ''}`}
            />
            {!!input && (
                <TouchableOpacity onPress={() => onInput('')} accessibilityLabel="Clear search">
                    <Ionicons name="close-circle" size={16} color="#8A8F98" />
                </TouchableOpacity>
            )}
        </View>
    );

    let body: React.ReactNode;
    if (unavailable) {
        body = <Text className="text-gray-500 text-center text-sm mt-10 px-6">GIFs aren&apos;t set up on this server.</Text>;
    } else if (!source) {
        // Categories grid, Trending first
        const tiles = [{ name: 'Trending', query: TRENDING, preview: '' } as GifCategory, ...(categories || [])];
        body = categories === null ? (
            <ActivityIndicator color="#E11D48" style={{ marginTop: 40 }} />
        ) : (
            <ScrollView contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', padding: GAP / 2 }}>
                {tiles.map(c => (
                    <TouchableOpacity
                        key={c.query}
                        onPress={() => (c.query === TRENDING ? show(TRENDING) : setInput(c.query))}
                        style={{ width: colWidth, height: 72, margin: GAP / 2 }}
                        className="rounded-lg overflow-hidden bg-[#2B2D31] items-center justify-center"
                    >
                        {!!c.preview && (
                            <Image source={{ uri: c.preview }} style={{ position: 'absolute', width: '100%', height: '100%' }} contentFit="cover" />
                        )}
                        <View style={{ position: 'absolute', width: '100%', height: '100%', backgroundColor: 'rgba(0,0,0,0.45)' }} />
                        <View className="flex-row items-center">
                            {c.query === TRENDING && <Ionicons name="trending-up" size={16} color="white" style={{ marginRight: 6 }} />}
                            <Text className="text-white font-bold capitalize" numberOfLines={1}>{c.name}</Text>
                        </View>
                    </TouchableOpacity>
                ))}
            </ScrollView>
        );
    } else {
        body = (
            <ScrollView
                scrollEventThrottle={100}
                onScroll={({ nativeEvent: n }) => {
                    if (n.contentOffset.y + n.layoutMeasurement.height > n.contentSize.height - 300) loadMore();
                }}
                contentContainerStyle={{ padding: GAP }}
            >
                <View className="flex-row" style={{ gap: GAP }}>
                    {columns.map((col, i) => (
                        <View key={i} style={{ width: colWidth, gap: GAP }}>
                            {col.map(g => (
                                <TouchableOpacity key={g.slug} onPress={() => onSelect(g, source === TRENDING ? '' : source)}
                                    accessibilityLabel={g.title || 'GIF'}>
                                    <Image
                                        source={{ uri: g.preview }}
                                        style={{ width: colWidth, height: colWidth * (g.previewHeight / g.previewWidth), borderRadius: 6, backgroundColor: '#2B2D31' }}
                                        contentFit="cover"
                                        autoplay
                                    />
                                </TouchableOpacity>
                            ))}
                        </View>
                    ))}
                </View>
                {loading && <ActivityIndicator color="#E11D48" style={{ marginVertical: 12 }} />}
                {!loading && !error && results.length === 0 && (
                    <Text className="text-gray-500 text-center text-sm mt-8">No GIFs found</Text>
                )}
                {!!error && (
                    <TouchableOpacity onPress={() => load(source, results.length ? page + 1 : 1)}>
                        <Text className="text-gray-400 text-center text-sm mt-4">{error} · Tap to retry</Text>
                    </TouchableOpacity>
                )}
            </ScrollView>
        );
    }

    return (
        <View style={{ height }} className="bg-[#1E1F22] rounded-xl border border-gray-800 overflow-hidden"
            onLayout={e => setWidth(e.nativeEvent.layout.width)}>
            {searchBar}
            <View className="flex-1 mt-1">{width > 0 && body}</View>
            <Text className="text-gray-600 text-[10px] text-right px-2 pb-1">Powered by KLIPY</Text>
        </View>
    );
}
