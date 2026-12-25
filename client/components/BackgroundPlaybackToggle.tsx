import React from 'react';
import { Alert, Platform, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FRAMED } from './VolumeControl';
import { setBackgroundPlayback, useBackgroundPlayback } from '../systems/audio/backgroundPlayback';

const ACCENT = '#E11D48';

/** Native only: keep the music playing when leaving the app, or pause it. */
export default function BackgroundPlaybackToggle({ framed }: { framed?: boolean }) {
    const enabled = useBackgroundPlayback();
    if (Platform.OS === 'web') return null;

    const toggle = () => {
        setBackgroundPlayback(!enabled);
        Alert.alert(
            enabled ? 'Background playback off' : 'Background playback on',
            enabled ? 'Music pauses when you leave the app.' : 'Music keeps playing when you leave the app.'
        );
    };

    return (
        <TouchableOpacity
            onPress={toggle}
            accessibilityRole="switch"
            accessibilityState={{ checked: enabled }}
            accessibilityLabel="Keep playing in the background"
            className="p-2"
        >
            <Ionicons name={enabled ? 'phone-portrait' : 'phone-portrait-outline'} size={16} color={framed ? FRAMED.fill : enabled ? ACCENT : '#ccc'} />
        </TouchableOpacity>
    );
}
