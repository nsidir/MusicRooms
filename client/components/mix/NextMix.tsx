'use no memo';
// Opted out of the React Compiler: the countdown reads the shared clock during
// render and re-renders on a timer.

import React, { useEffect, useReducer } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { clock } from '../../systems/sync/Clock';
import { ArmedMix, RoomTransition } from '../../systems/mix/types';

interface Props {
    /** What it is, e.g. "Blend · 8 bars". */
    label: string;
    armed: ArmedMix | null;
    transition: RoomTransition | null;
    onMixNow: () => void;
    onCancel: () => void;
}

/** DJ only: when the next mix starts, and a button to start it now. */
export default function NextMix({ label, armed, transition, onMixNow, onCancel }: Props) {
    const [, tick] = useReducer((x: number) => x + 1, 0);
    useEffect(() => {
        const id = setInterval(tick, 500);
        return () => clearInterval(id);
    }, []);

    const now = clock.now();
    const mixing = !!transition && now < transition.endsAt;
    const startAt = mixing ? transition.startAt : armed?.startAt;
    const seconds = startAt ? Math.max(0, Math.ceil((startAt - now) / 1000)) : null;
    const status = seconds === 0 && mixing ? 'Mixing' : seconds === null ? null
        : `in ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

    return (
        <View className="flex-row items-center mt-2">
            <Text className="text-gray-400 text-xs flex-1 mr-2" numberOfLines={1}>
                Next mix: <Text className="text-gray-200 font-bold">{label}</Text>{status ? `  ${status}` : ''}
            </Text>
            {!mixing && (
                <TouchableOpacity onPress={armed?.now ? onCancel : onMixNow} className="bg-gray-800 px-3 py-1 rounded-full">
                    <Text className="text-gray-300 text-xs font-bold">{armed?.now ? 'Cancel' : 'Mix now'}</Text>
                </TouchableOpacity>
            )}
        </View>
    );
}
