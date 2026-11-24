import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { formatKey } from '../../systems/mix/camelot';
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
