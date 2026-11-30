/**
 * Drag-to-reorder geometry for the queue (pure, no React).
 * Rows are measured top to bottom in list coordinates.
 */

export interface RowLayout {
    y: number;
    height: number;
}

/**
 * The index a row dragged from `from` by `dy` pixels lands on: the row whose
 * slot holds the dragged row's centre, clamped to the list.
 */
export const dropIndex = (rows: RowLayout[], from: number, dy: number): number => {
    const dragged = rows[from];
    if (!dragged) return from;
    const centre = dragged.y + dragged.height / 2 + dy;
    let to = from;
    if (dy > 0) {
        for (let i = from + 1; i < rows.length; i++) {
            if (centre > rows[i].y + rows[i].height / 2) to = i;
        }
    } else {
        for (let i = from - 1; i >= 0; i--) {
            if (centre < rows[i].y + rows[i].height / 2) to = i;
        }
    }
    return to;
};

/**
 * How far row `i` moves to make room while row `from` hovers over slot `to`
 * (the dragged row's height, up or down; 0 for rows outside the gap).
 */
export const makeRoomOffset = (i: number, from: number, to: number, draggedHeight: number): number => {
    if (from < to && i > from && i <= to) return -draggedHeight;
    if (to < from && i >= to && i < from) return draggedHeight;
    return 0;
};

/** `items` with the one at `from` moved to `to`. */
export const moveItem = <T>(items: T[], from: number, to: number): T[] => {
    const out = items.slice();
    const [item] = out.splice(from, 1);
    out.splice(to, 0, item);
    return out;
};
