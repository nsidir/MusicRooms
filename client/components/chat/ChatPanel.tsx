import React, { ReactNode, useRef, useState } from 'react';
import { GestureResponderEvent, Platform, StyleProp, Text, View, ViewStyle } from 'react-native';
import { GRIP } from '../../systems/layout/phoneRoom';

/** Less than this is a tap, px. */
const DRAG_PX = 4;
const STEP = 60;

interface Props {
    height: number;
    most: number;
    /** Let go at this height; without it the panel keeps its size. */
    onResize?: (height: number) => void;
    /** The grip was tapped. */
    onToggle: () => void;
    /** Beside the grip, on the right. */
    aside?: ReactNode;
    style?: StyleProp<ViewStyle>;
    children: ReactNode;
}

/** The chat on phones: drag its grip up or down to size it, tap the grip to fold and unfold it. */
export default function ChatPanel({ height, most, onResize, onToggle, aside, style, children }: Props) {
    // Its height under the finger; the room only hears of the last one
    const [held, setHeld] = useState<number | null>(null);
    const grab = useRef({ y: 0, height: 0, moved: false });
    const at = (e: GestureResponderEvent) => Math.max(GRIP, Math.min(most, grab.current.height + grab.current.y - e.nativeEvent.pageY));
    const folded = height <= GRIP;

    /** Whether the grip is being dragged. A quick swipe may bring no moves before its end. */
    const drag = (e: GestureResponderEvent) => {
        if (Math.abs(e.nativeEvent.pageY - grab.current.y) > DRAG_PX) grab.current.moved = true;
        return grab.current.moved;
    };

    const end = (e: GestureResponderEvent) => {
        setHeld(null);
        drag(e);
        if (grab.current.moved) onResize?.(at(e));
        else onToggle();
    };

    return (
        <View className="rounded-t-2xl border-t border-gray-700 overflow-hidden" style={[style, { height: held ?? height }]}>
            <View
                onStartShouldSetResponder={() => !!onResize}
                onResponderTerminationRequest={() => false}
                onResponderGrant={(e) => { grab.current = { y: e.nativeEvent.pageY, height, moved: false }; return true; }}
                onResponderMove={(e) => { if (drag(e)) setHeld(at(e)); }}
                onResponderRelease={end}
                onResponderTerminate={() => setHeld(null)}
                hitSlop={{ top: 10 }}
                accessible
                accessibilityRole="adjustable"
                accessibilityLabel="Chat size"
                accessibilityValue={{ min: GRIP, max: Math.round(most), now: Math.round(height) }}
                accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }, { name: 'activate' }]}
                onAccessibilityAction={(e) => {
                    if (e.nativeEvent.actionName === 'activate') onToggle();
                    else onResize?.(Math.max(GRIP, Math.min(most, height + (e.nativeEvent.actionName === 'increment' ? STEP : -STEP))));
                }}
                className="flex-row items-center justify-center"
                style={[{ height: GRIP - 1 }, Platform.OS === 'web' ? ({ cursor: 'ns-resize', touchAction: 'none', userSelect: 'none' } as object) : null]}
            >
                {folded && <Text className="text-gray-300 text-xs font-bold absolute left-4">Chat</Text>}
                <View className="bg-gray-400 rounded-full" style={{ width: 44, height: 5 }} />
            </View>
            <View className="absolute right-4 justify-center" style={{ height: GRIP - 1 }}>{aside}</View>
            {children}
        </View>
    );
}
