import React, { useRef, useState } from 'react';
import { GestureResponderEvent, Platform, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

const STORAGE_KEY = 'musicrooms.cinema.volume';

export interface VolumeState {
    volume: number; // 0..1
    muted: boolean;
}

// Kept for the session (and on web, across visits) so the next film keeps
// the viewer's level
let saved: VolumeState = (() => {
    if (Platform.OS !== 'web') return { volume: 1, muted: false };
    try {
        const raw = JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) || 'null');
        if (raw && typeof raw.volume === 'number' && raw.volume >= 0 && raw.volume <= 1) {
            return { volume: raw.volume, muted: !!raw.muted };
        }
    } catch {
        // storage unavailable
    }
    return { volume: 1, muted: false };
})();

export const savedVolume = (): VolumeState => saved;

const persist = (state: VolumeState) => {
    saved = state;
    if (Platform.OS !== 'web') return;
    try {
        globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
        // storage unavailable
    }
};

const TRACK_WIDTH = 84;

/** Mute button + drag / tap slider for this viewer's own volume. */
export default function VolumeControl({ onChange }: { onChange: (state: VolumeState) => void }) {
    const [state, setState] = useState<VolumeState>(saved);
    const stateRef = useRef(state);
    const apply = (next: VolumeState) => {
        stateRef.current = next;
        setState(next);
        persist(next);
        onChange(next);
    };

    const setFromX = (x: number) => {
        const volume = Math.round(Math.min(1, Math.max(0, x / TRACK_WIDTH)) * 100) / 100;
        apply({ volume, muted: volume === 0 });
    };

    // Plain responder props: the track's left edge is found on touch-down
    // (pageX - locationX) and every move is measured from it
    const trackLeft = useRef(0);
    const responder = {
        onStartShouldSetResponder: () => true,
        onMoveShouldSetResponder: () => true,
        onResponderTerminationRequest: () => false,
        onResponderGrant: (e: GestureResponderEvent) => {
            trackLeft.current = e.nativeEvent.pageX - e.nativeEvent.locationX;
            setFromX(e.nativeEvent.locationX);
        },
        onResponderMove: (e: GestureResponderEvent) => setFromX(e.nativeEvent.pageX - trackLeft.current),
    };

    const level = state.muted ? 0 : state.volume;
    const icon = level === 0 ? 'volume-mute' : level < 0.5 ? 'volume-low' : 'volume-high';
    const toggleMute = () => {
        const s = stateRef.current;
        // Unmuting from a dragged-to-zero level comes back at a usable volume
        apply(s.muted || s.volume === 0 ? { volume: s.volume || 0.5, muted: false } : { ...s, muted: true });
    };

    return (
        <View className="flex-row items-center">
            <TouchableOpacity onPress={toggleMute} accessibilityLabel={level === 0 ? 'Unmute' : 'Mute'} className="p-2">
                <Ionicons name={icon} size={16} color="#ccc" />
            </TouchableOpacity>
            <View
                {...responder}
                accessibilityRole="adjustable"
                accessibilityLabel="Volume"
                accessibilityValue={{ min: 0, max: 100, now: Math.round(level * 100) }}
                accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                onAccessibilityAction={(e) => {
                    const step = e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1;
                    setFromX((level + step) * TRACK_WIDTH);
                }}
                style={{ width: TRACK_WIDTH, height: 24, justifyContent: 'center', ...(Platform.OS === 'web' ? { cursor: 'pointer' } as object : {}) }}
            >
                <View pointerEvents="none" style={{ height: 4, borderRadius: 2, backgroundColor: '#374151' }}>
                    <View style={{ width: `${level * 100}%`, height: 4, borderRadius: 2, backgroundColor: '#E11D48' }} />
                </View>
                <View
                    pointerEvents="none"
                    style={{ position: 'absolute', left: level * TRACK_WIDTH - 6, width: 12, height: 12, borderRadius: 6, backgroundColor: '#F3F4F6' }}
                />
            </View>
        </View>
    );
}
