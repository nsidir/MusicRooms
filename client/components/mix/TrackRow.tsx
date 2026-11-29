import React from 'react';
import { Image, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { TrackMeta } from '../../systems/mix/types';
import { CamelotBadge, formatDuration, SPARKLE_GREEN, thumbnailUrl } from './ui';

export interface ReorderProps {
    /** DJ only: move the item one place up / down (undefined = can't). */
    onMoveUp?: () => void;
    onMoveDown?: () => void;
}

/** Stacked ▲ / ▼ buttons for reordering a queued item. */
function ReorderButtons({ onMoveUp, onMoveDown }: ReorderProps) {
    if (!onMoveUp && !onMoveDown) return null;
    const button = (icon: 'chevron-up' | 'chevron-down', label: string, onPress?: () => void) => (
        <TouchableOpacity
            onPress={onPress}
            disabled={!onPress}
            accessibilityLabel={label}
            hitSlop={{ top: 4, bottom: 4, left: 8, right: 8 }}
            style={{ paddingHorizontal: 4, opacity: onPress ? 1 : 0.25 }}
        >
            <Ionicons name={icon} size={16} color="#9CA3AF" />
        </TouchableOpacity>
    );
    return (
        <View className="pl-2">
            {button('chevron-up', 'Move up', onMoveUp)}
            {button('chevron-down', 'Move down', onMoveDown)}
        </View>
    );
}

interface TrackRowProps extends ReorderProps {
    videoId: string;
    title: string;
    subtitle?: string;
    meta: TrackMeta;
    /** Highlight as the track playing now. */
    nowPlaying?: boolean;
    onMenu?: () => void;
}

/**
 * A track in the mix list: artwork, title, and the DJ column — BPM, Camelot
 * key and length (from analysis, or the DJ's own tags).
 */
export function TrackRow({ videoId, title, subtitle, meta, nowPlaying, onMenu, onMoveUp, onMoveDown }: TrackRowProps) {
    const duration = formatDuration(meta.analysis?.duration);
    return (
        <View className="flex-row items-center py-2">
            <View>
                <Image source={{ uri: thumbnailUrl(videoId) }} style={{ width: 52, height: 52, borderRadius: 4, backgroundColor: '#222' }} />
                {nowPlaying && (
                    <View style={{ position: 'absolute', bottom: 3, right: 3, backgroundColor: 'rgba(0,0,0,0.7)', borderRadius: 8, padding: 2 }}>
                        <Ionicons name="volume-high" size={10} color={SPARKLE_GREEN} />
                    </View>
                )}
            </View>
            <View className="flex-1 ml-3 mr-2">
                <Text className={`text-base ${nowPlaying ? 'text-green-400' : 'text-white'}`} numberOfLines={1}>{title}</Text>
                {!!subtitle && <Text className="text-gray-400 text-xs mt-0.5" numberOfLines={1}>{subtitle}</Text>}
            </View>
            <View className="items-end">
                {!!meta.bpm && <Text className="text-gray-200 text-xs">{Math.round(meta.bpm)} bpm</Text>}
                <View className="flex-row items-center mt-1">
                    <CamelotBadge keyName={meta.key} />
                    {!!duration && <Text className="text-gray-300 text-xs ml-2">{duration}</Text>}
                </View>
                {!meta.bpm && !meta.key && !duration && meta.analysis === undefined && (
                    <Text className="text-gray-600 text-[10px]">not analysed</Text>
                )}
            </View>
            <ReorderButtons onMoveUp={onMoveUp} onMoveDown={onMoveDown} />
            {onMenu ? (
                <TouchableOpacity onPress={onMenu} className="pl-3 py-2" accessibilityLabel="Track options">
                    <Ionicons name="ellipsis-vertical" size={16} color="#9CA3AF" />
                </TouchableOpacity>
            ) : <View style={{ width: 8 }} />}
        </View>
    );
}

/** A queued film / episode: poster, title, quality. */
export function CinemaRow({ title, subtitle, poster, quality, onMenu, onMoveUp, onMoveDown }: ReorderProps & {
    title: string;
    subtitle?: string;
    poster?: string | null;
    quality?: string | null;
    onMenu?: () => void;
}) {
    return (
        <View className="flex-row items-center py-2">
            {poster ? (
                <Image source={{ uri: poster }} style={{ width: 52, height: 52, borderRadius: 4, backgroundColor: '#222' }} resizeMode="cover" />
            ) : (
                <View style={{ width: 52, height: 52, borderRadius: 4 }} className="bg-gray-800 items-center justify-center">
                    <Ionicons name="film-outline" size={20} color="#666" />
                </View>
            )}
            <View className="flex-1 ml-3 mr-2">
                <Text className="text-white text-base" numberOfLines={1}>
                    <Ionicons name="film" size={13} color="#E11D48" /> {title}
                </Text>
                {!!subtitle && <Text className="text-gray-400 text-xs mt-0.5" numberOfLines={1}>{subtitle}</Text>}
            </View>
            {!!quality && <Text className="text-gray-300 text-xs">{quality}</Text>}
            <ReorderButtons onMoveUp={onMoveUp} onMoveDown={onMoveDown} />
            {onMenu ? (
                <TouchableOpacity onPress={onMenu} className="pl-3 py-2" accessibilityLabel="Options">
                    <Ionicons name="ellipsis-vertical" size={16} color="#9CA3AF" />
                </TouchableOpacity>
            ) : <View style={{ width: 8 }} />}
        </View>
    );
}

interface HandoffProps {
    label: string;
    /** Custom / auto transition set (sparkle + bright) vs the room default. */
    custom: boolean;
    auto?: boolean;
    onPress?: () => void;
}

/** The "✦ Auto ›" pill between two tracks, on a connector line. */
export function HandoffPill({ label, custom, auto, onPress }: HandoffProps) {
    const content = (
        <View className="flex-row items-center bg-[#2A2A2A] rounded-lg px-3 py-1.5 self-start">
            {auto || custom ? (
                <View style={{ backgroundColor: auto ? SPARKLE_GREEN : '#3BA3E6', borderRadius: 3, width: 16, height: 16, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name={auto ? 'sparkles' : 'git-merge'} size={10} color="#111" />
                </View>
            ) : (
                <Ionicons name="git-merge-outline" size={14} color="#6B7280" />
            )}
            <Text className={`ml-2 text-sm ${custom ? 'text-white' : 'text-gray-400'}`}>{label}</Text>
            {onPress && <Ionicons name="chevron-forward" size={14} color="#9CA3AF" style={{ marginLeft: 6 }} />}
        </View>
    );
    return (
        <View className="flex-row" style={{ marginLeft: 22 }}>
            <View style={{ width: 2, backgroundColor: '#333', marginRight: 10 }} />
            <View className="py-1.5">
                {onPress ? <TouchableOpacity onPress={onPress}>{content}</TouchableOpacity> : content}
            </View>
        </View>
    );
}
