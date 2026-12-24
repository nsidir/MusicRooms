import React from 'react';
import { Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { DECOR_SECTIONS, Decoration, surpriseDecor, toggleDecor, windowSeason } from '../../systems/room/decor';
import { DECOR_ART, DRIFT_ART, WINDOW_ART } from './decorArt';

interface Props {
    /** Ids of what is in the room now. */
    value: string[];
    onChange: (next: string[]) => void;
}

function Picture({ item }: { item: Decoration }) {
    if (item.id === 'fireflies') return <Ionicons name="sparkles" size={24} color="#FFD65C" />;
    if (item.id === 'snow') return <Ionicons name="snow" size={26} color="#EAF6FF" />;
    if (item.place === 'window') {
        return (
            <View style={{ width: 70, height: 43 }}>
                <Image source={WINDOW_ART[windowSeason(item.id)]} style={{ position: 'absolute', width: 70, height: 43 }} />
                <Image source={WINDOW_ART.frame} style={{ width: 70, height: 43 }} />
            </View>
        );
    }
    const source = DECOR_ART[item.id] || DRIFT_ART[item.id][0];
    // Of a garland, its first stretch
    if (item.place === 'hanging') {
        return <View style={{ width: 64, height: 44, overflow: 'hidden' }}><Image source={source} style={{ width: 200, height: 44 }} /></View>;
    }
    return <Image source={source} style={{ width: 54, height: 46 }} resizeMode="contain" />;
}

/** Every decoration as a button: tap to add it, tap again to take it away. */
export default function DecorPicker({ value, onChange }: Props) {
    const action = (label: string, icon: 'shuffle' | 'trash-outline', onPress: () => void) => (
        <TouchableOpacity onPress={onPress} accessibilityRole="button" className="flex-row items-center bg-gray-800 rounded-full px-3 py-2 mr-2">
            <Ionicons name={icon} size={14} color="#F6DDC4" />
            <Text className="text-gray-200 text-xs font-bold ml-1">{label}</Text>
        </TouchableOpacity>
    );
    return (
        <View>
            <View className="flex-row mb-3">
                {action('Surprise me', 'shuffle', () => onChange(surpriseDecor()))}
                {action('Clear all', 'trash-outline', () => onChange([]))}
            </View>
            {DECOR_SECTIONS.map(section => (
                <View key={section.title} className="mb-3">
                    <Text className="text-gray-300 text-xs font-bold mb-2">
                        {section.title}{section.one && <Text className="text-gray-500 font-normal">  one at a time</Text>}
                    </Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                        {section.items.map(item => {
                            const on = value.includes(item.id);
                            return (
                                <TouchableOpacity
                                    key={item.id}
                                    onPress={() => onChange(toggleDecor(value, item.id))}
                                    accessibilityRole="switch"
                                    accessibilityState={{ checked: on }}
                                    accessibilityLabel={item.name}
                                    className={`items-center rounded-xl border-2 pt-2 pb-1 ${on ? 'border-primary bg-primary/20' : 'border-gray-700 bg-dark'}`}
                                    style={{ width: 82 }}
                                >
                                    <View style={{ height: 48, justifyContent: 'center' }}><Picture item={item} /></View>
                                    <Text numberOfLines={1} className={`text-[10px] mt-1 ${on ? 'text-white font-bold' : 'text-gray-400'}`}>{item.name}</Text>
                                    {on && (
                                        <View className="absolute bg-primary rounded-full items-center justify-center" style={{ top: 3, right: 3, width: 16, height: 16 }}>
                                            <Ionicons name="checkmark" size={11} color="white" />
                                        </View>
                                    )}
                                </TouchableOpacity>
                            );
                        })}
                    </ScrollView>
                </View>
            ))}
        </View>
    );
}

/** The picker at the bottom of the room, which stays in view and changes with every tap. */
export function DecorPanel({ value, onChange, onClose }: Props & { onClose: () => void }) {
    return (
        <View
            className="bg-surface border border-gray-700 rounded-2xl"
            style={{ position: 'absolute', left: 8, right: 8, bottom: 8, maxWidth: 640, maxHeight: '46%', zIndex: 60, boxShadow: '0 8px 30px rgba(0, 0, 0, 0.5)' }}
        >
            <View className="flex-row items-center justify-between px-4 py-3 border-b border-gray-800">
                <Text className="text-white text-base font-bold">Decorate the room</Text>
                <TouchableOpacity onPress={onClose} accessibilityRole="button" className="bg-primary rounded-full px-4 py-1.5">
                    <Text className="text-white text-xs font-bold">Done</Text>
                </TouchableOpacity>
            </View>
            <ScrollView className="px-4 pt-3" contentContainerStyle={{ paddingBottom: 8 }}>
                <DecorPicker value={value} onChange={onChange} />
            </ScrollView>
        </View>
    );
}
