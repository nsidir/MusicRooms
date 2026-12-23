import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { vars } from 'nativewind';
import { INK, LAMP, PAPER, PAPER_VARS, RUST } from '../../systems/room/den';
import type { Palette } from '../../systems/room/settings';

/** The notebook: cream paper, with the shared components inside it in dark ink. */
// One flat object: NativeWind appends an element's classes to a style array, which would leak them to every user
export const PAPER_STYLE = { backgroundColor: PAPER, borderColor: '#D9B48C', ...vars(PAPER_VARS) };

/** The wooden frame around the player; DenRadio draws the wood and the cat. */
export const RADIO_STYLE = {
    marginTop: 48, padding: 16, borderWidth: 4, borderColor: INK, borderRadius: 36, backgroundColor: '#8C5130',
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

export function DenRadio({ plant }: { plant: boolean }) {
    return (
        <>
            <Image
                source={require('../../assets/images/den/wood.jpg')}
                style={[StyleSheet.absoluteFill, { width: '100%', height: '100%', borderRadius: 31 }]}
                resizeMode="cover"
            />
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderWidth: 2, borderColor: '#D9A066', borderRadius: 31 }]} />
            {plant && (
                <Image source={require('../../assets/images/den/plant.png')} style={{ position: 'absolute', top: -70, right: 170, width: 72, height: 72 }} resizeMode="contain" />
            )}
            <Image
                source={require('../../assets/images/den/cat.png')}
                style={{ position: 'absolute', top: -57, right: 34, width: 104, height: 58 }}
                resizeMode="contain"
                accessibilityLabel="A sleeping cat"
            />
        </>
    );
}

const NOTES = ['love it', 'so cozy', 'again!'];

/** One-tap chat messages. */
export function DenNotes({ handwriting, onSend }: { handwriting?: string; onSend: (text: string) => void }) {
    return (
        <View className="flex-row gap-2 px-2 pt-2">
            {NOTES.map(note => (
                <TouchableOpacity
                    key={note}
                    onPress={() => onSend(note)}
                    accessibilityRole="button"
                    accessibilityLabel={`Send "${note}"`}
                    className="flex-1 items-center justify-center"
                    style={{ height: 40, borderRadius: 20, borderWidth: 2, borderColor: INK, backgroundColor: LAMP }}
                >
                    <Text style={{ color: INK, fontFamily: handwriting, fontSize: handwriting ? 20 : 14 }}>{note}</Text>
                </TouchableOpacity>
            ))}
        </View>
    );
}

/** Who wrote a note. */
export const noteAuthorStyle = (handwriting?: string) =>
    ({ color: RUST, fontFamily: handwriting, fontSize: handwriting ? 20 : 13, fontWeight: handwriting ? undefined : '700' as const });
