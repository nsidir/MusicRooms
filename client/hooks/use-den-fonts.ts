import { useEffect, useState } from 'react';
import { loadAsync } from 'expo-font';
import { Caveat_600SemiBold } from '@expo-google-fonts/caveat/600SemiBold';
import { Fraunces_600SemiBold } from '@expo-google-fonts/fraunces/600SemiBold';

/** The Cozy den's fonts, downloaded only by rooms in that style. False = use the system font. */
export function useDenFonts(active: boolean) {
    const [loaded, setLoaded] = useState(false);
    useEffect(() => {
        if (!active) return;
        let mounted = true;
        loadAsync({ Caveat_600SemiBold, Fraunces_600SemiBold })
            .then(() => mounted && setLoaded(true))
            .catch(() => {}); // the system font stays
        return () => { mounted = false; };
    }, [active]);
    return active && loaded;
}
