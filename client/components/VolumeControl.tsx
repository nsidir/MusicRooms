import React, { useRef } from 'react';
import { GestureResponderEvent, Platform, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getListenerVolume, listenerLevel, setListenerVolume, useListenerVolume } from '../systems/audio/listenerVolume';

const TRACK_WIDTH = 84;
/** Colours of the controls that sit on a style's frame. */
export const FRAMED = { fill: '#FFF1DD', track: 'rgba(0, 0, 0, 0.5)' };

/**
 * Mute button + drag / tap slider for this listener's own volume (music and
 * Cinema share it; see systems/audio/listenerVolume).
 */
export default function VolumeControl({ framed }: { framed?: boolean }) {
    const state = useListenerVolume();
    const apply = setListenerVolume;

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
            return true; // keeps Android's scroller from taking the touch
        },
        onResponderMove: (e: GestureResponderEvent) => setFromX(e.nativeEvent.pageX - trackLeft.current),
    };

    const level = listenerLevel(state);
    const icon = level === 0 ? 'volume-mute' : level < 0.5 ? 'volume-low' : 'volume-high';
    const toggleMute = () => {
        const s = getListenerVolume();
        // Unmuting from a dragged-to-zero level comes back at a usable volume
        apply(s.muted || s.volume === 0 ? { volume: s.volume || 0.5, muted: false } : { ...s, muted: true });
    };

    return (
        <View className="flex-row items-center">
            <TouchableOpacity onPress={toggleMute} accessibilityLabel={level === 0 ? 'Unmute' : 'Mute'} className="p-2">
                <Ionicons name={icon} size={16} color={framed ? FRAMED.fill : '#ccc'} />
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
                <View pointerEvents="none" style={{ height: 4, borderRadius: 2, backgroundColor: framed ? FRAMED.track : '#374151' }}>
                    <View style={{ width: `${level * 100}%`, height: 4, borderRadius: 2, backgroundColor: framed ? FRAMED.fill : '#E11D48' }} />
                </View>
                <View
                    pointerEvents="none"
                    style={{ position: 'absolute', left: level * TRACK_WIDTH - 6, width: 12, height: 12, borderRadius: 6, backgroundColor: '#F3F4F6' }}
                />
            </View>
        </View>
    );
}
