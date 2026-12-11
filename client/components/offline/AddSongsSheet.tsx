import React, { useState } from 'react';
import { ActivityIndicator, FlatList, Image, KeyboardAvoidingView, Modal, Platform, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { downloadTrack, useDownloads } from '../../services/downloads';
import { addToPlaylist } from '../../services/playlists';
import { OfflinePlaylist } from '../../systems/offline/library';
import { searchYouTube, SearchResult, videoTitle, youtubeIdFrom } from '../../systems/stream/search';

interface Props {
    /** Songs picked here go into this playlist too (null: just saved to the phone). */
    playlist: OfflinePlaylist | null;
    onClose: () => void;
}

/**
 * Find songs on YouTube (search, or paste a link) and save them to the phone,
 * straight from YouTube, so it works with the MusicRooms server down.
 */
export default function AddSongsSheet({ playlist, onClose }: Props) {
    const insets = useSafeAreaInsets();
    const { tracks, saving } = useDownloads();
    const [query, setQuery] = useState('');
    const [results, setResults] = useState<SearchResult[]>([]);
    const [searching, setSearching] = useState(false);
    const [message, setMessage] = useState<string | null>(null);
    const [added, setAdded] = useState<Set<string>>(() => new Set(playlist?.songs.map(s => s.videoId)));
    const [failed, setFailed] = useState<Set<string>>(new Set());

    const search = async () => {
        const q = query.trim();
        if (!q) return;
        const linked = youtubeIdFrom(q);
        setSearching(true);
        setMessage(null);
        try {
            const found = linked
                ? [{ videoId: linked, title: (await videoTitle(linked)) ?? linked, channel: null, duration: null }]
                : await searchYouTube(q);
            setResults(found);
            if (found.length === 0) setMessage('No songs found.');
        } catch {
            setMessage('Search needs an internet connection. Check yours and try again.');
        } finally {
            setSearching(false);
        }
    };

    const pick = (r: SearchResult) => {
        const { title } = r;
        if (playlist) addToPlaylist(playlist.id, { videoId: r.videoId, title });
        setAdded(prev => new Set(prev).add(r.videoId));
        setFailed(prev => {
            const next = new Set(prev);
            next.delete(r.videoId);
            return next;
        });
        if (!tracks.some(t => t.videoId === r.videoId)) {
            downloadTrack(r.videoId, title).catch(() => setFailed(prev => new Set(prev).add(r.videoId)));
        }
    };

    const status = (videoId: string) => {
        if (failed.has(videoId)) return { icon: 'alert-circle' as const, color: '#F87171', label: 'Couldn’t save. Tap to retry' };
        if (saving.includes(videoId)) return { icon: null, color: '', label: 'Saving…' };
        if (tracks.some(t => t.videoId === videoId)) return { icon: 'checkmark-circle' as const, color: '#22C55E', label: 'On this phone' };
        if (added.has(videoId)) return { icon: 'checkmark-circle' as const, color: '#22C55E', label: 'Added' };
        return null;
    };

    return (
        <Modal visible animationType="slide" transparent onRequestClose={onClose}>
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 justify-end bg-black/60">
                <View className="bg-dark rounded-t-2xl border-t border-gray-800" style={{ height: '88%', paddingBottom: insets.bottom }}>
                    <View className="flex-row items-center justify-between px-5 pt-4 pb-2">
                        <View className="flex-1">
                            <Text className="text-white text-lg font-bold">Add songs</Text>
                            <Text className="text-gray-500 text-xs" numberOfLines={1}>
                                {playlist ? `To “${playlist.name}” and this phone` : 'Saved on this phone'}
                            </Text>
                        </View>
                        <TouchableOpacity onPress={onClose} className="p-2" accessibilityLabel="Close">
                            <Ionicons name="close" size={22} color="#ccc" />
                        </TouchableOpacity>
                    </View>

                    <View className="flex-row items-center mx-5 my-2 bg-surface border border-gray-700 rounded-xl px-3">
                        <Ionicons name="search" size={16} color="#888" />
                        <TextInput
                            className="flex-1 text-white py-3 ml-2"
                            placeholder="Search YouTube or paste a link"
                            placeholderTextColor="#666"
                            value={query}
                            onChangeText={setQuery}
                            onSubmitEditing={search}
                            returnKeyType="search"
                            autoFocus
                        />
                        {searching && <ActivityIndicator size="small" color="#E11D48" />}
                    </View>

                    {message && <Text className="text-gray-400 text-sm text-center mt-6 px-8">{message}</Text>}

                    <FlatList
                        data={results}
                        keyExtractor={r => r.videoId}
                        keyboardShouldPersistTaps="handled"
                        contentContainerClassName="px-5 pb-6"
                        renderItem={({ item }) => {
                            const s = status(item.videoId);
                            const done = !!s && s.icon === 'checkmark-circle';
                            return (
                                <TouchableOpacity
                                    onPress={() => (done ? undefined : pick(item))}
                                    disabled={done || s?.label === 'Saving…'}
                                    className="flex-row items-center py-2 border-b border-gray-800"
                                    accessibilityLabel={`Add ${item.title}`}
                                >
                                    <Image
                                        source={{ uri: `https://i.ytimg.com/vi/${item.videoId}/mqdefault.jpg` }}
                                        style={{ width: 64, height: 36, borderRadius: 4, backgroundColor: '#222' }}
                                    />
                                    <View className="flex-1 mx-3">
                                        <Text className="text-white text-sm" numberOfLines={2}>{item.title}</Text>
                                        <Text className="text-gray-500 text-xs mt-0.5" numberOfLines={1}>
                                            {s ? s.label : [item.channel, item.duration].filter(Boolean).join(' · ')}
                                        </Text>
                                    </View>
                                    {s?.icon ? (
                                        <Ionicons name={s.icon} size={24} color={s.color} />
                                    ) : s ? (
                                        <ActivityIndicator size="small" color="#E11D48" />
                                    ) : (
                                        <Ionicons name="add-circle-outline" size={24} color="#E11D48" />
                                    )}
                                </TouchableOpacity>
                            );
                        }}
                    />
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
}
