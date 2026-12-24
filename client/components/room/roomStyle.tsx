import React, { ReactNode, createContext, useContext, useMemo } from 'react';
import type { RoomStyle } from '../../systems/room/settings';
import { INK, INK_SOFT } from '../../systems/room/den';

interface RoomStyleValue {
    style: RoomStyle;
    /** Den: handwriting, once its font is there. */
    handwriting?: string;
    /** The style's font for titles, once it is there. */
    titleFont?: string;
}

const RoomStyleContext = createContext<RoomStyleValue>({ style: 'classic' });

/** The room's style, for the shared components that look different in it. */
export function RoomStyleProvider({ style, handwriting, titleFont, children }: RoomStyleValue & { children: ReactNode }) {
    const value = useMemo(() => ({ style, handwriting, titleFont }), [style, handwriting, titleFont]);
    return <RoomStyleContext.Provider value={value}>{children}</RoomStyleContext.Provider>;
}

export const useRoomStyle = () => useContext(RoomStyleContext);

/** On the den's paper. Icons take a colour instead of a class, so they ask here. */
export const PaperContext = createContext(false);

export const useIconColors = () => {
    const paper = useContext(PaperContext);
    return {
        soft: paper ? INK_SOFT : '#9CA3AF',
        button: paper ? INK : '#ccc',
        chat: paper ? INK_SOFT : '#B5BAC1',
        strong: paper ? INK : '#FFFFFF',
        placeholder: paper ? INK_SOFT : '#666',
    };
};
