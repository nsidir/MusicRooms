import React, { ReactNode, RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { GestureResponderEvent, Platform, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { dropIndex, edgeScrollSpeed, makeRoomOffset, moveItem, stackRows } from '../../systems/mix/reorder';
import type { EdgeScroller } from './edgeScroll';
import { useIconColors } from '../room/roomStyle';

interface DragHandleProps {
    onStart: (pageY: number) => void;
    onMove: (pageY: number) => void;
    onEnd: (pageY: number, dropped: boolean) => void;
}

/** The ≡ grip: press and drag it to move the row. */
function DragHandle({ onStart, onMove, onEnd }: DragHandleProps) {
    const icons = useIconColors();
    const pageY = (e: GestureResponderEvent) => e.nativeEvent.pageY;

    return (
        <View
            onStartShouldSetResponder={() => true}
            onMoveShouldSetResponder={() => true}
            // Keep the drag once it started, even if a parent scroller asks for it
            onResponderTerminationRequest={() => false}
            // true: Android's own scroller would otherwise take the touch after a few px
            onResponderGrant={(e) => { onStart(pageY(e)); return true; }}
            onResponderMove={(e) => onMove(pageY(e))}
            onResponderRelease={(e) => onEnd(pageY(e), true)}
            onResponderTerminate={(e) => onEnd(pageY(e), false)}
            accessibilityLabel="Drag to reorder"
            style={[
                { paddingLeft: 12, paddingRight: 6, paddingVertical: 14 },
                // Web: no page scroll or text selection while dragging
                Platform.OS === 'web' ? ({ cursor: 'grab', touchAction: 'none', userSelect: 'none' } as any) : null,
            ]}
        >
            <Ionicons name="reorder-three" size={20} color={icons.soft} />
        </View>
    );
}

interface DraggableListProps<T> {
    items: T[];
    keyOf: (item: T, index: number) => string;
    /** false = no handles (non-DJ listeners). */
    enabled: boolean;
    /** Called on drop with the item's old and new index. */
    onMove: (item: T, from: number, to: number) => void;
    /** A drag started / ended: parent scrollers are disabled meanwhile. */
    onDragActive?: (active: boolean) => void;
    /** `handle` is null when reordering is disabled. */
    renderItem: (item: T, index: number, handle: ReactNode) => ReactNode;
    /** The list this one sits in: scrolled while a row is held near its top or bottom edge. */
    scroller?: EdgeScroller;
}

/** Over its neighbours. Android draws by elevation; a zIndex that changes there takes the row out of the screen and puts it back, mid-touch. */
const LIFTED = Platform.OS === 'android' ? { elevation: 10 } : { zIndex: 10 };

interface RowProps {
    held: boolean;
    /** Moved this far to make room for the held row. */
    offset: number;
    /** Where the held row leaves the function that moves it. */
    followRef: RefObject<((dy: number) => void) | null>;
    onHeight: (height: number) => void;
    children: ReactNode;
}

/** Follows the finger on its own, so a drag doesn't draw the whole list again with every move. */
function Row({ held, offset, followRef, onHeight, children }: RowProps) {
    const [dy, setDy] = useState(0);
    useLayoutEffect(() => {
        if (!held) return;
        followRef.current = setDy;
        return () => {
            followRef.current = null;
            setDy(0);
        };
    }, [held, followRef]);
    return (
        <View
            collapsable={false}
            onLayout={(e) => onHeight(e.nativeEvent.layout.height)}
            className={held ? 'bg-surface' : ''}
            style={[{ transform: [{ translateY: held ? dy : offset }], borderRadius: 8 }, held && LIFTED]}
        >
            {children}
        </View>
    );
}

/** A drag in progress: where the finger and the scroller started, and where they are. */
interface Gesture {
    key: string;
    startY: number;
    y: number;
    startOffset: number;
    top: number;
    bottom: number;
}

/** How far a held row has travelled: finger movement plus whatever the list scrolled meanwhile. */
const travel = (g: Gesture, scroller?: EdgeScroller) => g.y - g.startY + (scroller ? scroller.offset() - g.startOffset : 0);

/**
 * A vertical list whose rows can be dragged by their grip to any position.
 * The dropped order is shown right away and replaced by the next `items`
 * (the server's confirmed order).
 */
export function DraggableList<T>({ items, keyOf, enabled, onMove, onDragActive, renderItem, scroller }: DraggableListProps<T>) {
    // Heights only: positions follow from the order, since a row that moves
    // without resizing gets no new layout event on web
    const [heights, setHeights] = useState<Record<string, number>>({});
    // The held row and the place it would land on
    const [drag, setDrag] = useState<{ key: string; to: number } | null>(null);
    const followRef = useRef<((dy: number) => void) | null>(null);
    // The dropped order, until `items` changes (the server's answer)
    const [pending, setPending] = useState<{ base: T[]; order: T[] } | null>(null);
    const gesture = useRef<Gesture | null>(null);

    const shown = pending && pending.base === items ? pending.order : items;
    const keys = shown.map(keyOf);
    const rows = stackRows(keys.map((k) => heights[k] ?? 0));
    const from = drag ? keys.indexOf(drag.key) : -1;
    const to = drag && from >= 0 ? drag.to : -1;
    const draggedHeight = from >= 0 ? rows[from].height : 0;

    /** Move the held row to where the finger is now. */
    const place = () => {
        const g = gesture.current;
        const i = g ? keys.indexOf(g.key) : -1;
        if (!g || i < 0) return;
        const dy = travel(g, scroller);
        followRef.current?.(dy);
        const target = dropIndex(rows, i, dy);
        setDrag((d) => (d && d.key === g.key && d.to !== target ? { ...d, to: target } : d));
    };
    const placeNow = useRef(place);
    useEffect(() => { placeNow.current = place; });

    // While held near an edge of the scroller, scroll it a little every frame
    const dragging = !!drag;
    useEffect(() => {
        if (!dragging || !scroller) return;
        scroller.hold(true);
        let frame = 0;
        const tick = () => {
            const g = gesture.current;
            if (g && g.bottom > g.top) {
                const speed = edgeScrollSpeed(g.y, g.top, g.bottom, g.startY);
                const before = scroller.offset();
                if (speed !== 0 && scroller.scrollTo(before + speed) !== before) placeNow.current();
            }
            frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => {
            cancelAnimationFrame(frame);
            scroller.hold(false);
        };
    }, [dragging, scroller]);

    const start = (key: string, pageY: number) => {
        const g: Gesture = { key, startY: pageY, y: pageY, startOffset: scroller?.offset() ?? 0, top: 0, bottom: 0 };
        gesture.current = g;
        scroller?.measure((top, bottom) => {
            g.top = top;
            g.bottom = bottom;
        });
        setDrag({ key, to: keys.indexOf(key) });
        onDragActive?.(true);
    };

    const move = (key: string, pageY: number) => {
        const g = gesture.current;
        if (!g || g.key !== key) return;
        g.y = pageY;
        place();
    };

    const finish = (key: string, pageY: number, dropped: boolean) => {
        const g = gesture.current;
        gesture.current = null;
        setDrag(null);
        onDragActive?.(false);
        const i = keys.indexOf(key);
        if (!dropped || i < 0 || !g || g.key !== key) return;
        g.y = pageY;
        const target = dropIndex(rows, i, travel(g, scroller));
        if (target === i) return;
        setPending({ base: items, order: moveItem(shown, i, target) });
        onMove(shown[i], i, target);
    };

    return (
        <View>
            {shown.map((item, index) => {
                const key = keys[index];
                const handle = enabled ? (
                    <DragHandle
                        onStart={(pageY) => start(key, pageY)}
                        onMove={(pageY) => move(key, pageY)}
                        onEnd={(pageY, dropped) => finish(key, pageY, dropped)}
                    />
                ) : null;
                return (
                    <Row
                        key={key}
                        held={index === from}
                        offset={from >= 0 ? makeRoomOffset(index, from, to, draggedHeight) : 0}
                        followRef={followRef}
                        onHeight={(height) => setHeights((prev) => (prev[key] === height ? prev : { ...prev, [key]: height }))}
                    >
                        {renderItem(item, index, handle)}
                    </Row>
                );
            })}
        </View>
    );
}
