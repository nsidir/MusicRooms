import React, { useRef, useState } from 'react';
import { Image, ScrollView, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useDragScroll } from '../../hooks/use-drag-scroll';
import type { Decoration } from '../../systems/room/decoration';
import { DecorStyle, decorSections, surpriseDecor, toggleDecor, windowSeason } from '../../systems/room/decor';
import { isWorld } from '../../systems/room/worlds';
import { DECOR_ART, DRIFT_ART, WINDOW_ART } from './decorArt';
import { AIR_ICONS } from './worlds/airIcons';
import { WORLD_ART } from './worlds/art';

interface Props {
    style: DecorStyle;
    /** Ids of what is in the room now. */
    value: string[];
    onChange: (next: string[]) => void;
}

function Picture({ style, item }: { style: DecorStyle; item: Decoration }) {
    const icon = item.place === 'air' ? AIR_ICONS[item.id] : undefined;
    if (icon) return <Ionicons name={icon.name} size={26} color={icon.color} />;
    if (style === 'den' && item.place === 'view') {
        return (
            <View style={{ width: 70, height: 43 }}>
                <Image source={WINDOW_ART[windowSeason(item.id)]} style={{ position: 'absolute', width: 70, height: 43 }} />
                <Image source={WINDOW_ART.frame} style={{ width: 70, height: 43 }} />
            </View>
        );
    }
    const source = (isWorld(style) ? WORLD_ART[style][item.id] : DECOR_ART[item.id]) || DRIFT_ART[item.id][0];
    if (item.place === 'view') return <Image source={source} style={{ width: 66, height: 42, borderRadius: 6 }} resizeMode="cover" />;
    // Of what hangs, its first stretch
    if (item.place === 'hanging') {
        return <View style={{ width: 64, height: 44, justifyContent: 'center', overflow: 'hidden' }}><Image source={source} style={{ width: 190, height: item.height * 0.79 }} /></View>;
    }
    return <Image source={source} style={{ width: 58, height: 46 }} resizeMode="contain" />;
}

/** Every decoration as a button: tap to add it, tap again to take it away. `onSection`: where each section starts, px. */
export default function DecorPicker({ style, value, onChange, onSection }: Props & { onSection?: (title: string, y: number) => void }) {
    return (
        <View>
            {decorSections(style).map(section => (
                <View key={section.title} className="mb-4" onLayout={e => onSection?.(section.title, e.nativeEvent.layout.y)}>
                    <Text className="text-gray-300 text-xs font-bold mb-2">
                        {section.title}{section.one && <Text className="text-gray-500 font-normal">  one at a time</Text>}
                    </Text>
                    <View className="flex-row flex-wrap" style={{ gap: 8 }}>
                        {section.items.map(item => {
                            const on = value.includes(item.id);
                            return (
                                <TouchableOpacity
                                    key={item.id}
                                    onPress={() => onChange(toggleDecor(style, value, item.id))}
                                    accessibilityRole="switch"
                                    accessibilityState={{ checked: on }}
                                    accessibilityLabel={item.name}
                                    className={`items-center rounded-xl border-2 pt-2 pb-1 ${on ? 'border-primary bg-primary/20' : 'border-gray-700 bg-dark'}`}
                                    style={{ width: 78 }}
                                >
                                    <View style={{ height: 48, justifyContent: 'center' }}><Picture style={style} item={item} /></View>
                                    <Text numberOfLines={1} className={`text-[10px] mt-1 px-1 ${on ? 'text-white font-bold' : 'text-gray-400'}`}>{item.name}</Text>
                                    {on && (
                                        <View className="absolute bg-primary rounded-full items-center justify-center" style={{ top: 3, right: 3, width: 16, height: 16 }}>
                                            <Ionicons name="checkmark" size={11} color="white" />
                                        </View>
                                    )}
                                </TouchableOpacity>
                            );
                        })}
                    </View>
                </View>
            ))}
        </View>
    );
}

/** Fill the room at random, or empty it. */
export function DecorShortcuts({ style, onChange }: Omit<Props, 'value'>) {
    const action = (label: string, icon: 'shuffle' | 'trash-outline', next: () => string[]) => (
        <TouchableOpacity onPress={() => onChange(next())} accessibilityRole="button" className="flex-row items-center bg-gray-800 rounded-full px-3 py-1.5 mr-2">
            <Ionicons name={icon} size={14} color="white" />
            <Text className="text-gray-200 text-xs font-bold ml-1">{label}</Text>
        </TouchableOpacity>
    );
    return (
        <View className="flex-row">
            {action('Surprise me', 'shuffle', () => surpriseDecor(style))}
            {action('Clear all', 'trash-outline', () => [])}
        </View>
    );
}

/** The picker over the lower middle of the room, which stays in view and changes with every tap. */
export function DecorPanel({ onClose, ...picker }: Props & { onClose: () => void }) {
    const phone = useWindowDimensions().width < 600;
    const scroller = useDragScroll();
    const starts = useRef<Record<string, number>>({});
    const [section, setSection] = useState('');
    const titles = decorSections(picker.style).map(s => s.title);
    const current = section || titles[0];

    const shortcuts = <DecorShortcuts style={picker.style} onChange={picker.onChange} />;
    const goTo = (title: string) => scroller.current?.scrollTo({ y: starts.current[title] || 0, animated: true });
    const onScroll = (y: number) => {
        const passed = titles.filter(title => (starts.current[title] || 0) <= y + 24);
        setSection(passed[passed.length - 1] || titles[0]);
    };
    return (
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 8, right: 8, bottom: 16, top: 0, alignItems: 'center', justifyContent: 'flex-end', zIndex: 60 }}>
            <View
                className="bg-surface border border-gray-700 rounded-2xl"
                style={{ width: '100%', maxWidth: 780, maxHeight: phone ? '60%' : '52%', boxShadow: '0 8px 30px rgba(0, 0, 0, 0.5)' }}
            >
                <View className="flex-row flex-wrap items-center justify-between px-4 pt-3" style={{ gap: 8 }}>
                    <Text className="text-white text-base font-bold flex-1">Decorate the room</Text>
                    {!phone && shortcuts}
                    <TouchableOpacity onPress={onClose} accessibilityRole="button" className="bg-primary rounded-full px-4 py-1.5">
                        <Text className="text-white text-xs font-bold">Done</Text>
                    </TouchableOpacity>
                </View>
                {phone && <View className="px-4 pt-2">{shortcuts}</View>}
                <View className="flex-row flex-wrap px-4 py-3 border-b border-gray-800" style={{ gap: 6 }}>
                    {titles.map(title => (
                        <TouchableOpacity
                            key={title}
                            onPress={() => goTo(title)}
                            accessibilityRole="button"
                            accessibilityLabel={`Go to ${title}`}
                            className={`rounded-full px-3 py-1 border ${title === current ? 'bg-primary/20 border-primary' : 'bg-dark border-gray-700'}`}
                        >
                            <Text className={`text-xs ${title === current ? 'text-white font-bold' : 'text-gray-300'}`}>{title}</Text>
                        </TouchableOpacity>
                    ))}
                </View>
                <ScrollView
                    ref={scroller}
                    className="px-4 pt-3"
                    contentContainerStyle={{ paddingBottom: 8 }}
                    onScroll={e => onScroll(e.nativeEvent.contentOffset.y)}
                    scrollEventThrottle={50}
                >
                    <DecorPicker {...picker} onSection={(title, y) => { starts.current[title] = y; }} />
                </ScrollView>
            </View>
        </View>
    );
}
