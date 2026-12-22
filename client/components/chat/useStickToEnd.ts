import { RefObject, useMemo, useRef } from 'react';
import { FlatList, LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ScrollView } from 'react-native';
import { onScrolled, StickState } from '../../systems/chat/stickToEnd';

interface ListListeners {
    onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
    onLayout: (e: LayoutChangeEvent) => void;
    onContentSizeChange: (width: number, height: number) => void;
}

/**
 * Keeps a chat FlatList on its newest message while the reader is at the end.
 * It scrolls whenever the content or the list itself changes size, not when a
 * message arrives: rows render in batches, so the end keeps moving for a while.
 * `also` receives the same events (e.g. useEdgeScroll's listeners).
 */
export function useStickToEnd(ref: RefObject<FlatList<any> | null>, also?: ListListeners) {
    const state = useRef<StickState>({ stuck: true, offset: 0 });

    return useMemo(() => {
        const follow = () => {
            if (!state.current.stuck) return;
            // The scroll view's own end: FlatList.scrollToEnd goes to an estimate from row heights
            const scrollView = ref.current?.getScrollResponder() as unknown as ScrollView | null | undefined;
            scrollView?.scrollToEnd({ animated: false });
        };
        return {
            /** Follow the end from the next size change on. */
            stick: () => { state.current.stuck = true; },
            /** Stay put until the reader is back at the end. */
            release: () => { state.current.stuck = false; },
            listeners: {
                scrollEventThrottle: 16,
                onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
                    const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
                    state.current = onScrolled(state.current, contentOffset.y, layoutMeasurement.height, contentSize.height);
                    also?.onScroll(e);
                },
                onLayout: (e: LayoutChangeEvent) => {
                    also?.onLayout(e);
                    follow();
                },
                onContentSizeChange: (w: number, h: number) => {
                    also?.onContentSizeChange(w, h);
                    follow();
                },
            },
        };
    }, [ref, also]);
}
