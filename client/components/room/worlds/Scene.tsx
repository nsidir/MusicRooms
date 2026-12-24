import React, { ReactNode, useState } from 'react';
import { GestureResponderEvent, Image, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import type { Decoration } from '../../../systems/room/decoration';
import { WORLDS, WorldId } from '../../../systems/room/worlds';
import type { Garden } from '../../../systems/room/worlds/play';
import { WORLD_ART } from './art';
import { CABINET } from './looks';
import { Mover } from './Movers';
import { Standing } from './Standing';
import { WorldEffects } from './WorldEffects';

/** What every world's scene gets. */
export interface WorldProps {
    roomId: string;
    /** Decorations in the scene. */
    view?: string;
    standing: Decoration[];
    movers: Decoration[];
    /** There is music. */
    playing: boolean;
    garden?: Garden;
}

export interface Size {
    width: number;
    height: number;
    phone: boolean;
}

/** Views are drawn this wide for their height; the ground is at the bottom. */
const VIEW_RATIO = 880 / 150;

/** Where a press was, 0..1 across. */
const across = (e: GestureResponderEvent, width: number) => {
    const { locationX, offsetX } = e.nativeEvent as unknown as { locationX?: number; offsetX?: number };
    return Math.min(1, Math.max(0, (locationX ?? offsetX ?? width / 2) / width));
};

interface Props extends WorldProps {
    world: WorldId;
    /** Between the view and what stands there; and over everything. */
    back?: (size: Size) => ReactNode;
    front?: (size: Size) => ReactNode;
    /** The ground things stand on, px from the bottom. */
    lift?: number;
    call?: number;
    /** The scene itself was pressed. */
    onPress?: (x: number) => void;
    pressLabel?: string;
    /** A decoration was tapped. */
    onTap?: (id: string) => void;
}

/** A world's scene over the player: the top of the cabinet. What there is to do in it is found by tapping things. */
export function Scene({ world, view, standing, movers, playing, back, front, lift = 8, call, onPress, pressLabel, onTap }: Props) {
    const phone = useWindowDimensions().width < 600;
    const [width, setWidth] = useState(0);
    const height = WORLDS[world].strip[phone ? 'phone' : 'wide'];
    const { fill, edge, radius } = CABINET[world];
    const size = { width, height, phone };
    const viewWidth = Math.max(width, height * VIEW_RATIO);
    return (
        <View style={{ borderWidth: 4, borderBottomWidth: 0, borderColor: edge, borderTopLeftRadius: radius, borderTopRightRadius: radius, overflow: 'hidden', backgroundColor: fill, marginTop: 4 }}>
            <View onLayout={e => setWidth(e.nativeEvent.layout.width)} style={{ height, overflow: 'hidden', backgroundColor: WORLDS[world].page }}>
                {width > 0 && (
                    <>
                        {view && (
                            <Image
                                source={WORLD_ART[world][view]}
                                style={{ position: 'absolute', bottom: 0, left: (width - viewWidth) * 0.65, width: viewWidth, height: viewWidth / VIEW_RATIO }}
                            />
                        )}
                        {onPress && (
                            <Pressable
                                style={StyleSheet.absoluteFill}
                                onPress={e => onPress(across(e, width))}
                                accessibilityRole="button"
                                accessibilityLabel={pressLabel}
                            />
                        )}
                        {back?.(size)}
                        <Standing world={world} items={standing} playing={playing} width={width} lift={lift} most={phone ? 0.78 : 1} onTap={onTap} />
                        {movers.map((item, i) => (
                            <Mover key={item.id} world={world} item={item} index={i} scale={phone ? 0.72 : 0.92} width={width} height={height} call={call} onTap={onTap} />
                        ))}
                        {front?.(size)}
                        <WorldEffects world={world} width={width} height={height} />
                    </>
                )}
            </View>
        </View>
    );
}
