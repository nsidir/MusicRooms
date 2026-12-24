import React, { ComponentType } from 'react';
import type { WorldId } from '../../../systems/room/worlds';
import { Arcade } from './Arcade';
import { Garden } from './Garden';
import { Lodge } from './Lodge';
import { Orbit } from './Orbit';
import { Reef } from './Reef';
import type { WorldProps } from './Scene';
import { Stage } from './Stage';

const SCENES: Record<WorldId, ComponentType<WorldProps>> = { reef: Reef, orbit: Orbit, arcade: Arcade, garden: Garden, stage: Stage, lodge: Lodge };

/** The world's scene over the player, with what there is to do in it. */
export function WorldScene({ world, ...props }: WorldProps & { world: WorldId }) {
    const Of = SCENES[world];
    return <Of {...props} />;
}
