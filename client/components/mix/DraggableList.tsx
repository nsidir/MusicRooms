import React, { ReactNode, useRef, useState } from 'react';
import { GestureResponderEvent, Platform, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { dropIndex, makeRoomOffset, moveItem, RowLayout } from '../../systems/mix/reorder';

interface DragHandleProps {
    onStart: () => void;
    onMove: (dy: number) => void;
    onEnd: (dy: number, dropped: boolean) => void;
}

/** The ≡ grip: press and drag it to move the row. */
function DragHandle({ onStart, onMove, onEnd }: DragHandleProps) {
    // pageY where the press began; dy is measured from it
    const startY = useRef(0);
    const dyOf = (e: GestureResponderEvent) => e.nativeEvent.pageY - startY.current;

    return (
        <View
            onStartShouldSetResponder={() => true}
            onMoveShouldSetResponder={() => true}
            // Keep the drag once it started, even if a parent scroller asks for it
            onResponderTerminationRequest={() => false}
            onResponderGrant={(e) => {
                startY.current = e.nativeEvent.pageY;
                onStart();
            }}
            onResponderMove={(e) => onMove(dyOf(e))}
            onResponderRelease={(e) => onEnd(dyOf(e), true)}
            onResponderTerminate={(e) => onEnd(dyOf(e), false)}
            accessibilityLabel="Drag to reorder"
            style={[
                { paddingLeft: 8, paddingRight: 2, paddingVertical: 12 },
                // Web: no page scroll or text selection while dragging
                Platform.OS === 'web' ? ({ cursor: 'grab', touchAction: 'none', userSelect: 'none' } as any) : null,
            ]}
        >
            <Ionicons name="reorder-three" size={20} color="#9CA3AF" />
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
}

interface Drag {
    key: string;
    from: number;
    dy: number;
}

/**
 * A vertical list whose rows can be dragged by their grip to any position.
 * The dropped order is shown right away and replaced by the next `items`
 * (the server's confirmed order).
 */
export function DraggableList<T>({ items, keyOf, enabled, onMove, onDragActive, renderItem }: DraggableListProps<T>) {
    const [layouts, setLayouts] = useState<Record<string, RowLayout>>({});
    const [drag, setDrag] = useState<Drag | null>(null);
    // The dropped order, until `items` changes (the server's answer)
    const [pending, setPending] = useState<{ base: T[]; order: T[] } | null>(null);

    const shown = pending && pending.base === items ? pending.order : items;
    const keys = shown.map(keyOf);
    const rows = keys.map((k) => layouts[k] ?? { y: 0, height: 0 });
    const from = drag ? keys.indexOf(drag.key) : -1;
    const to = drag && from >= 0 ? dropIndex(rows, from, drag.dy) : -1;
    const draggedHeight = from >= 0 ? rows[from].height : 0;

    const finish = (key: string, dy: number, dropped: boolean) => {
        setDrag(null);
        onDragActive?.(false);
        const i = keys.indexOf(key);
        if (!dropped || i < 0) return;
        const target = dropIndex(rows, i, dy);
        if (target === i) return;
        setPending({ base: items, order: moveItem(shown, i, target) });
        onMove(shown[i], i, target);
    };

    return (
        <View>
            {shown.map((item, index) => {
                const key = keys[index];
                const isDragged = index === from;
                const offset = isDragged ? drag!.dy : from >= 0 ? makeRoomOffset(index, from, to, draggedHeight) : 0;
                const handle = enabled ? (
                    <DragHandle
                        onStart={() => {
                            setDrag({ key, from: index, dy: 0 });
                            onDragActive?.(true);
                        }}
                        onMove={(dy) => setDrag((d) => (d && d.key === key ? { ...d, dy } : d))}
                        onEnd={(dy, dropped) => finish(key, dy, dropped)}
                    />
                ) : null;
                return (
                    <View
                        key={key}
                        onLayout={(e) => {
                            const { y, height } = e.nativeEvent.layout;
                            setLayouts((prev) => (prev[key]?.y === y && prev[key]?.height === height ? prev : { ...prev, [key]: { y, height } }));
                        }}
                        style={{
                            transform: [{ translateY: offset }],
                            zIndex: isDragged ? 10 : 0,
                            elevation: isDragged ? 10 : 0,
                            opacity: isDragged ? 0.9 : 1,
                            backgroundColor: isDragged ? '#1F1F1F' : undefined,
                            borderRadius: isDragged ? 8 : 0,
                        }}
                    >
                        {renderItem(item, index, handle)}
                    </View>
                );
            })}
        </View>
    );
}
