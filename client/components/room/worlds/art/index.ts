import type { ImageSourcePropType } from 'react-native';
import type { WorldId } from '../../../../systems/room/worlds';
import { ARCADE_ART } from './arcade';
import { GARDEN_ART } from './garden';
import { LODGE_ART } from './lodge';
import { ORBIT_ART } from './orbit';
import { REEF_ART } from './reef';
import { STAGE_ART } from './stage';

/** Pictures by decoration id, plus `page` (behind the room) and what the world's own play needs. */
export type WorldArt = Record<string, ImageSourcePropType>;

export const WORLD_ART: Record<WorldId, WorldArt> = {
    reef: REEF_ART, orbit: ORBIT_ART, arcade: ARCADE_ART, garden: GARDEN_ART, stage: STAGE_ART, lodge: LODGE_ART,
};
