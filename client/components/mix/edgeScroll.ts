import { RefObject, useEffect, useMemo, useRef } from 'react';
import { FlatList, LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ScrollView } from 'react-native';

/** What a DraggableList needs from the list it scrolls while a row is held at an edge. */
export interface EdgeScroller {
    /** Current scroll offset. */
    offset: () => number;
    /** Scroll to `y`, clamped to the content; returns the offset scrolled to. */
    scrollTo: (y: number) => number;
    /** Top and bottom of where its rows show, in window coordinates. */
    measure: (done: (top: number, bottom: number) => void) => void;
    /** While held, only `scrollTo` moves the list, so late scroll events don't bring an older offset back. */
    hold: (held: boolean) => void;
}

/**
 * Tracks a ScrollView / FlatList's offset and size so a DraggableList inside
 * it can scroll it. Spread `listeners` onto the scroller that `ref` points to.
 * `covered`: px at its top that lie under a sticky header.
 */
export function useEdgeScroll(ref: RefObject<ScrollView | FlatList<any> | null>, covered = 0) {
    const state = useRef({ offset: 0, viewport: 0, content: 0, held: false, covered });
    useEffect(() => { state.current.covered = covered; }, [covered]);
    return useMemo(() => {
        const host = (): any => {
            const node: any = ref.current;
            return node?.getNativeScrollRef?.() ?? node;
        };
        const scroller: EdgeScroller = {
            offset: () => state.current.offset,
            scrollTo: (y) => {
                const { viewport, content } = state.current;
                const target = Math.max(0, Math.min(Math.max(0, content - viewport), y));
                const node: any = ref.current;
                if (node?.scrollToOffset) node.scrollToOffset({ offset: target, animated: false });
                else node?.scrollTo?.({ y: target, animated: false });
                state.current.offset = target;
                return target;
            },
            measure: (done) => host()?.measureInWindow?.((_x: number, y: number, _w: number, h: number) => done(y + state.current.covered, y + h)),
            hold: (held) => { state.current.held = held; },
        };
        const listeners = {
            scrollEventThrottle: 16,
            onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => { if (!state.current.held) state.current.offset = e.nativeEvent.contentOffset.y; },
            onLayout: (e: LayoutChangeEvent) => { state.current.viewport = e.nativeEvent.layout.height; },
            onContentSizeChange: (_w: number, h: number) => { state.current.content = h; },
        };
        return { scroller, listeners };
    }, [ref]);
}
