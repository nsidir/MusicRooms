import React from 'react';
import { WORLDS } from '../../../systems/room/worlds';
import { Scene, WorldProps } from './Scene';
import { play } from './usePlay';

const MACHINES = WORLDS.arcade.decorations.filter(d => d.group === 'Machines').map(d => d.id);

/** Tap a machine: it pays out (WorldEffects draws the coins). */
export function Arcade(props: WorldProps) {
    return <Scene {...props} world="arcade" onTap={id => { if (MACHINES.includes(id)) play(props.roomId, 'coins'); }} />;
}
