import React, { useEffect, useRef, useState } from 'react';
import { NativeScrollEvent, NativeSyntheticEvent, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
    Automation, buildAutomation, EFFECT_LABELS, EffectShape, EQ_LABELS, EqShape, eqShape,
    FILTER_LABELS, FilterShape, filterShape, VOLUME_LABELS, VolumeShape, volumeShape
} from '../../systems/mix/automation';
import { AutomationPage } from './MixStage';
import { PAGE_COLORS, SPARKLE_GREEN } from './ui';

export const PAGES: AutomationPage[] = ['volume', 'eq', 'filter', 'effect'];

export const PAGE_TITLES: Record<AutomationPage, string> = {
    volume: 'Volume', eq: 'EQ', filter: 'Filter', effect: 'Effects'
};

const options = <T extends string>(labels: Record<T, string>) =>
    (Object.keys(labels) as T[]).filter(k => k !== 'custom');

/** Current option label shown on the editor's page rows ("Overlap", "End bass swap", …). */
export const pageValue = (a: Automation, page: AutomationPage): string => {
    switch (page) {
        case 'volume': return VOLUME_LABELS[a.volume.shape];
        case 'eq': return EQ_LABELS[a.eq.shape];
        case 'filter': return FILTER_LABELS[a.filter.shape];
        case 'effect': return EFFECT_LABELS[a.effect.shape];
    }
};

/** Apply a named option of a page. */
export const applyOption = (a: Automation, page: AutomationPage, option: string): Automation => {
    switch (page) {
        case 'volume': return { ...a, volume: { shape: option as VolumeShape, lane: volumeShape(option as Exclude<VolumeShape, 'custom'>) } };
        case 'eq': return { ...a, eq: eqShape(option as Exclude<EqShape, 'custom'>) };
        case 'filter': return { ...a, filter: filterShape(option as Exclude<FilterShape, 'custom'>) };
        case 'effect': return { ...a, effect: { shape: option as EffectShape } };
    }
};

const pageOptions: Record<AutomationPage, string[]> = {
    volume: options(VOLUME_LABELS),
    eq: options(EQ_LABELS),
    filter: options(FILTER_LABELS),
    effect: options(EFFECT_LABELS)
};

const pageLabel = (page: AutomationPage, option: string): string => {
    switch (page) {
        case 'volume': return VOLUME_LABELS[option as VolumeShape];
        case 'eq': return EQ_LABELS[option as EqShape];
        case 'filter': return FILTER_LABELS[option as FilterShape];
        case 'effect': return EFFECT_LABELS[option as EffectShape];
    }
};

const currentOption = (a: Automation, page: AutomationPage): string => {
    switch (page) {
        case 'volume': return a.volume.shape;
        case 'eq': return a.eq.shape;
        case 'filter': return a.filter.shape;
        case 'effect': return a.effect.shape;
    }
};

interface Props {
    automation: Automation;
    page: AutomationPage;
    /** Pages that need the audio engine (EQ, filter, effects) when it isn't available here. */
    engineAvailable: boolean;
    onPageChange: (page: AutomationPage) => void;
    onChange: (automation: Automation) => void;
    onCustomize: (page: AutomationPage) => void;
    onClose: () => void;
}

/**
 * Swipeable sheet with one page per automation type (Volume, EQ, Filter,
 * Effects): a checked list of named options plus "Customize", which switches
 * the stage above into point-editing mode for that page.
 */
export default function AutomationSheet({ automation, page, engineAvailable, onPageChange, onChange, onCustomize, onClose }: Props) {
    const [pageWidth, setPageWidth] = useState(0);
    const scroller = useRef<ScrollView>(null);
    const index = PAGES.indexOf(page);

    // Keep the pager on the selected page (e.g. when opened from a row)
    useEffect(() => {
        if (pageWidth > 0) scroller.current?.scrollTo({ x: index * pageWidth, animated: true });
    }, [index, pageWidth]);

    const onScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
        if (!pageWidth) return;
        const next = PAGES[Math.round(e.nativeEvent.contentOffset.x / pageWidth)];
        if (next && next !== page) onPageChange(next);
    };

    return (
        <View className="bg-[#282828] rounded-2xl pt-2 pb-3" onLayout={(e) => setPageWidth(e.nativeEvent.layout.width)}>
            <TouchableOpacity onPress={onClose} className="self-center py-1 px-6" accessibilityLabel="Close options">
                <View className="w-10 h-1 rounded-full bg-gray-500" />
            </TouchableOpacity>
            {pageWidth > 0 && (
                <ScrollView
                    ref={scroller}
                    horizontal
                    pagingEnabled
                    showsHorizontalScrollIndicator={false}
                    onMomentumScrollEnd={onScrollEnd}
                    onScrollEndDrag={onScrollEnd}
                    contentOffset={{ x: index * pageWidth, y: 0 }}
                >
                    {PAGES.map(p => {
                        const selected = currentOption(automation, p);
                        const needsEngine = p !== 'volume' && !engineAvailable;
                        return (
                            <View key={p} style={{ width: pageWidth }} className="px-5">
                                <View className="flex-row items-center justify-between py-3 border-b border-gray-700">
                                    <View className="flex-row items-center">
                                        <View style={{ width: 5, height: 22, borderRadius: 3, backgroundColor: PAGE_COLORS[p] }} />
                                        <Text className="text-white text-lg font-bold ml-3">{PAGE_TITLES[p]}</Text>
                                    </View>
                                    {p !== 'effect' && (
                                        <TouchableOpacity onPress={() => onCustomize(p)}>
                                            <Text style={{ color: SPARKLE_GREEN }} className="font-bold">Customize</Text>
                                        </TouchableOpacity>
                                    )}
                                </View>
                                {needsEngine && (
                                    <Text className="text-yellow-500/80 text-xs mt-2">
                                        Only heard with the audio engine (web, with track analysis enabled). Other listeners fall back to volume only.
                                    </Text>
                                )}
                                {pageOptions[p].map(option => (
                                    <TouchableOpacity
                                        key={option}
                                        onPress={() => onChange(applyOption(automation, p, option))}
                                        className="flex-row items-center justify-between py-3"
                                    >
                                        <Text className="text-gray-100 text-base flex-1">{pageLabel(p, option)}</Text>
                                        {selected === option && <Ionicons name="checkmark" size={22} color={SPARKLE_GREEN} />}
                                    </TouchableOpacity>
                                ))}
                                {selected === 'custom' && (
                                    <View className="flex-row items-center justify-between py-3">
                                        <Text className="text-gray-100 text-base">Custom</Text>
                                        <Ionicons name="checkmark" size={22} color={SPARKLE_GREEN} />
                                    </View>
                                )}
                            </View>
                        );
                    })}
                </ScrollView>
            )}
            <View className="flex-row justify-center mt-2">
                {PAGES.map(p => (
                    <TouchableOpacity key={p} onPress={() => onPageChange(p)} className="p-1">
                        <View className={`w-2 h-2 rounded-full ${p === page ? 'bg-white' : 'bg-gray-600'}`} />
                    </TouchableOpacity>
                ))}
            </View>
        </View>
    );
}

/** Fresh automation for a top-level preset choice that has no fixed shapes. */
export const defaultAutomation = () => buildAutomation('smooth_crossfade', 'none', 'none');
