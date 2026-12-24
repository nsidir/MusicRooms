import { useEffect, useRef } from 'react';
import { Platform, ScrollView } from 'react-native';

/** Farther than this is a drag, not a click, px. */
const DRAG_PX = 5;

/** Web: hold the mouse anywhere in the ScrollView and drag to scroll it. Touch screens already do. */
export function useDragScroll() {
    const ref = useRef<ScrollView>(null);
    useEffect(() => {
        if (Platform.OS !== 'web') return;
        const node = ref.current?.getScrollableNode() as HTMLElement | undefined;
        if (!node) return;
        let from: { y: number; top: number } | null = null;
        let dragged = false;
        const down = (e: MouseEvent) => {
            if (e.button !== 0) return;
            from = { y: e.clientY, top: node.scrollTop };
            dragged = false;
        };
        const move = (e: MouseEvent) => {
            if (!from) return;
            if (Math.abs(e.clientY - from.y) > DRAG_PX) dragged = true;
            if (dragged) node.scrollTop = from.top + from.y - e.clientY;
        };
        const up = () => { from = null; };
        // Letting go of a drag must not press what is under the mouse
        const click = (e: MouseEvent) => {
            if (!dragged) return;
            dragged = false;
            e.stopPropagation();
            e.preventDefault();
        };
        const noImageDrag = (e: DragEvent) => e.preventDefault();
        node.addEventListener('mousedown', down);
        node.addEventListener('click', click, true);
        node.addEventListener('dragstart', noImageDrag);
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', up);
        return () => {
            node.removeEventListener('mousedown', down);
            node.removeEventListener('click', click, true);
            node.removeEventListener('dragstart', noImageDrag);
            window.removeEventListener('mousemove', move);
            window.removeEventListener('mouseup', up);
        };
    }, []);
    return ref;
}
