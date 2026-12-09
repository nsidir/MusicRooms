import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { formatKey, toCamelot } from '../../systems/mix/camelot';
import { TrackMeta } from '../../systems/mix/types';

export const ACCENT = '#E11D48';

export function Chip({ label, active, onPress, disabled, small }: {
    label: string;
    active?: boolean;
    onPress?: () => void;
    disabled?: boolean;
    small?: boolean;
}) {
    return (
        <TouchableOpacity
            onPress={onPress}
            disabled={disabled || !onPress}
            className={`rounded-full border mr-2 mb-2 ${small ? 'px-2 py-0.5' : 'px-3 py-1.5'} ${active ? 'bg-primary border-primary' : 'bg-gray-800 border-gray-700'} ${disabled ? 'opacity-40' : ''}`}
        >
            <Text className={`${small ? 'text-[10px]' : 'text-xs'} font-bold ${active ? 'text-white' : 'text-gray-300'}`}>{label}</Text>
        </TouchableOpacity>
    );
}

export function SectionLabel({ children }: { children: React.ReactNode }) {
    return <Text className="text-gray-400 text-[11px] font-bold uppercase tracking-wider mb-2 mt-3">{children}</Text>;
}

/** Small BPM / key badges for a track. Renders nothing when neither is set. */
export function MetaBadges({ meta, onPress }: { meta: TrackMeta; onPress?: () => void }) {
    const key = formatKey(meta.key);
    if (!meta.bpm && !key) {
        return onPress ? (
            <TouchableOpacity onPress={onPress} className="px-1.5 py-0.5 rounded border border-dashed border-gray-700 ml-2">
                <Text className="text-gray-500 text-[10px]">BPM / key</Text>
            </TouchableOpacity>
        ) : null;
    }
    const content = (
        <View className="flex-row ml-2">
            {!!meta.bpm && (
                <View className="bg-gray-800 px-1.5 py-0.5 rounded mr-1">
                    <Text className="text-gray-300 text-[10px] font-bold">{Math.round(meta.bpm)} BPM</Text>
                </View>
            )}
            {!!key && (
                <View className="bg-gray-800 px-1.5 py-0.5 rounded">
                    <Text className="text-gray-300 text-[10px] font-bold">{key}</Text>
                </View>
            )}
        </View>
    );
    return onPress ? <TouchableOpacity onPress={onPress}>{content}</TouchableOpacity> : content;
}

// --- Track display helpers (queue rows, editor headers) ---

/** Key-wheel colours (as in common DJ software): hue walks round the wheel from 1 = teal. */
const CAMELOT_HUES = [175, 145, 95, 55, 32, 12, 350, 325, 290, 262, 228, 200];

export const camelotColor = (code: string | undefined | null): string => {
    const c = toCamelot(code);
    if (!c) return '#374151';
    const hue = CAMELOT_HUES[c.number - 1];
    // Majors (B) a little more saturated than minors (A)
    return c.letter === 'B' ? `hsl(${hue}, 75%, 52%)` : `hsl(${hue}, 60%, 66%)`;
};

/** Coloured Camelot code badge, e.g. "8A". */
export function CamelotBadge({ keyName }: { keyName?: string | null }) {
    const c = toCamelot(keyName);
    if (!c) return null;
    return (
        <View style={{ backgroundColor: camelotColor(c.code), borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1 }}>
            <Text style={{ color: '#111', fontSize: 12, fontWeight: '800' }}>{c.code}</Text>
        </View>
    );
}

export const thumbnailUrl = (videoId: string) => `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;

/** 237.4 → "03:57" */
export const formatDuration = (seconds?: number | null): string | null => {
    if (!seconds || !Number.isFinite(seconds)) return null;
    const s = Math.round(seconds);
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

/** Accent colour per automation page, used for curves, handles and labels. */
export const PAGE_COLORS = {
    volume: '#3BA3E6',
    eq: '#F5C518',
    filter: '#E98BEA',
    effect: '#34D399'
} as const;

export const SPARKLE_GREEN = '#1ED760';
