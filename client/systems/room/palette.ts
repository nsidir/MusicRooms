/** The 8 colour palettes, and colours as CSS variables. */
export interface Palette {
    id: string;
    name: string;
    /** Accent: buttons, highlights. */
    primary: string;
    /** Page background. */
    dark: string;
    /** Cards and panels. */
    surface: string;
}

export const PALETTES: Palette[] = [
    { id: 'default', name: 'Classic', primary: '#FF3366', dark: '#121212', surface: '#1E1E1E' },
    { id: 'ocean', name: 'Ocean', primary: '#22A6F2', dark: '#0B1621', surface: '#13263A' },
    { id: 'forest', name: 'Forest', primary: '#3DDC84', dark: '#0E1A12', surface: '#17291D' },
    { id: 'sunset', name: 'Sunset', primary: '#FF8A3D', dark: '#1C110C', surface: '#2D1B14' },
    { id: 'violet', name: 'Violet', primary: '#A970FF', dark: '#140F1F', surface: '#221A33' },
    { id: 'gold', name: 'Gold', primary: '#F5C542', dark: '#16130A', surface: '#262113' },
    { id: 'mono', name: 'Mono', primary: '#E5E5E5', dark: '#0A0A0A', surface: '#1A1A1A' },
    { id: 'neon', name: 'Neon', primary: '#39FF14', dark: '#08080F', surface: '#14142A' },
];

/** Every themed colour in its original value (as in global.css). */
export const CLASSIC_COLORS = {
    primary: '#FF3366', dark: '#121212', surface: '#1E1E1E',
    white: '#FFFFFF', 'gray-200': '#E5E7EB', 'gray-300': '#D1D5DB', 'gray-400': '#9CA3AF', 'gray-500': '#6B7280',
    'gray-600': '#4B5563', 'gray-700': '#374151', 'gray-800': '#1F2937',
    'green-400': '#4ADE80', pill: '#2B2D31', handoff: '#2A2A2A',
};

export const paletteById = (id: string | undefined): Palette =>
    PALETTES.find(p => p.id === id) || PALETTES[0];

/** Colours as space-separated RGB channels, for Tailwind's `rgb(var(--x) / alpha)`. */
export const colorVars = (colors: Record<string, string>): Record<string, string> =>
    Object.fromEntries(Object.entries(colors).map(([name, hex]) => {
        const n = parseInt(hex.slice(1), 16);
        return [`--color-${name}`, `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`];
    }));

/** The palette's three theme colours. */
export const paletteVars = ({ primary, dark, surface }: Palette): Record<string, string> =>
    colorVars({ primary, dark, surface });
