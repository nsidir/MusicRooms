import { useEffect, useState } from 'react';
import { loadAsync } from 'expo-font';
import { BebasNeue_400Regular } from '@expo-google-fonts/bebas-neue/400Regular';
import { Caveat_600SemiBold } from '@expo-google-fonts/caveat/600SemiBold';
import { Fraunces_600SemiBold } from '@expo-google-fonts/fraunces/600SemiBold';
import { Fredoka_600SemiBold } from '@expo-google-fonts/fredoka/600SemiBold';
import { Orbitron_700Bold } from '@expo-google-fonts/orbitron/700Bold';
import { PressStart2P_400Regular } from '@expo-google-fonts/press-start-2p/400Regular';
import { SpecialElite_400Regular } from '@expo-google-fonts/special-elite/400Regular';
import type { RoomStyle } from '../systems/room/settings';

interface StyleFonts {
    /** The room's name. */
    title?: string;
    /** Sizes differ a lot between them, px. */
    titleSize?: number;
    /** Names on notes. */
    handwriting?: string;
}

const FONTS: Partial<Record<RoomStyle, StyleFonts & { files: Parameters<typeof loadAsync>[0] }>> = {
    den: { title: 'Fraunces_600SemiBold', handwriting: 'Caveat_600SemiBold', files: { Caveat_600SemiBold, Fraunces_600SemiBold } },
    reef: { title: 'Fredoka_600SemiBold', titleSize: 22, files: { Fredoka_600SemiBold } },
    orbit: { title: 'Orbitron_700Bold', titleSize: 18, files: { Orbitron_700Bold } },
    arcade: { title: 'PressStart2P_400Regular', titleSize: 14, files: { PressStart2P_400Regular } },
    garden: { title: 'Fraunces_600SemiBold', files: { Fraunces_600SemiBold } },
    stage: { title: 'BebasNeue_400Regular', titleSize: 26, files: { BebasNeue_400Regular } },
    lodge: { title: 'SpecialElite_400Regular', titleSize: 22, files: { SpecialElite_400Regular } },
};

const NONE: StyleFonts = {};

/** The style's fonts, downloaded only by rooms in it. Until they are there, the system font. */
export function useStyleFonts(style: RoomStyle): StyleFonts {
    const [loaded, setLoaded] = useState<RoomStyle | null>(null);
    useEffect(() => {
        const fonts = FONTS[style];
        if (!fonts) return;
        let mounted = true;
        loadAsync(fonts.files)
            .then(() => mounted && setLoaded(style))
            .catch(() => {}); // the system font stays
        return () => { mounted = false; };
    }, [style]);
    return (loaded === style && FONTS[style]) || NONE;
}
