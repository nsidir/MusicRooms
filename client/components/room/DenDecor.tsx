import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { vars } from 'nativewind';
import { INK, PAPER, PAPER_VARS, RUST } from '../../systems/room/den';
import type { Palette } from '../../systems/room/settings';

/** The notebook: cream paper, with the shared components inside it in dark ink. */
// One flat object: NativeWind appends an element's classes to a style array, which would leak them to every user
export const PAPER_STYLE = { backgroundColor: PAPER, borderColor: '#A97C58', ...vars(PAPER_VARS) };

/** The wooden frame around the player; DenRadio draws the wood, DenShelf what stands on it. */
export const RADIO_STYLE = {
    padding: 16, borderWidth: 4, borderColor: INK, borderRadius: 36, backgroundColor: '#8C5130',
};

/** Behind the room: wallpaper, tinted by the room's palette, or the room's own background image. */
export function DenWall({ palette, hasBackground }: { palette: Palette; hasBackground: boolean }) {
    return (
        <>
            {!hasBackground && (
                <Image
                    source={require('../../assets/images/den/wall.jpg')}
                    style={[StyleSheet.absoluteFill, { width: '100%', height: '100%' }]}
                    resizeMode="cover"
                />
            )}
            {palette.id !== 'default' && (
                <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: palette.dark, opacity: 0.55 }]} />
            )}
        </>
    );
}

/** The radio's wood and brass edge. */
export function DenRadio() {
    return (
        <>
            <Image
                source={require('../../assets/images/den/wood.jpg')}
                style={[StyleSheet.absoluteFill, { width: '100%', height: '100%', borderRadius: 31 }]}
                resizeMode="cover"
            />
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderWidth: 2, borderColor: '#D9A066', borderRadius: 31 }]} />
        </>
    );
}

/** Who wrote a note. */
export const noteAuthorStyle = (handwriting?: string) =>
    ({ color: RUST, fontFamily: handwriting, fontSize: handwriting ? 20 : 13, fontWeight: handwriting ? undefined : '700' as const });
