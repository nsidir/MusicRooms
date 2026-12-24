import type { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';

/** The picker's icon for what is in the air and has no picture of its own. */
export const AIR_ICONS: Record<string, { name: ComponentProps<typeof Ionicons>['name']; color: string }> = {
    snow: { name: 'snow', color: '#EAF6FF' },
    fireflies: { name: 'sparkles', color: '#FFD65C' },
    bubbles: { name: 'ellipse-outline', color: '#BFF1FF' },
    plankton: { name: 'sparkles', color: '#5FF2E0' },
    minnows: { name: 'fish', color: '#FFB37A' },
    meteors: { name: 'flash', color: '#FFF1B8' },
    stardust: { name: 'star', color: '#FFFFFF' },
    dust: { name: 'sparkles', color: '#C48BFF' },
    pixels: { name: 'grid', color: '#FF4FA3' },
    notes: { name: 'musical-notes', color: '#3BE8FF' },
    scan: { name: 'scan', color: '#5DFF9B' },
    dandelions: { name: 'snow-outline', color: '#FFFBEA' },
    glitter: { name: 'sparkles', color: '#FFE14D' },
    spots: { name: 'flashlight', color: '#FF4FA3' },
    eyes: { name: 'eye', color: '#FFC94A' },
    embers: { name: 'flame', color: '#FF8A2C' },
    mist: { name: 'cloud', color: '#D5DEE2' },
    soap: { name: 'ellipse-outline', color: '#FFC4F0' },
};
