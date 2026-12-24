/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./app/**/*.{js,jsx,ts,tsx}", "./components/**/*.{js,jsx,ts,tsx}"],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      // primary / dark / surface come from CSS variables (defaults in global.css)
      // so a room can apply its palette (systems/room/settings.ts → paletteVars)
      // and its style (systems/room/den.ts)
      colors: {
        primary: 'rgb(var(--color-primary) / <alpha-value>)',
        dark: 'rgb(var(--color-dark) / <alpha-value>)',
        surface: 'rgb(var(--color-surface) / <alpha-value>)',
        secondary: '#888888',
        white: 'rgb(var(--color-white) / <alpha-value>)',
        gray: {
          200: 'rgb(var(--color-gray-200) / <alpha-value>)',
          300: 'rgb(var(--color-gray-300) / <alpha-value>)',
          400: 'rgb(var(--color-gray-400) / <alpha-value>)',
          500: 'rgb(var(--color-gray-500) / <alpha-value>)',
          600: 'rgb(var(--color-gray-600) / <alpha-value>)',
          700: 'rgb(var(--color-gray-700) / <alpha-value>)',
          800: 'rgb(var(--color-gray-800) / <alpha-value>)',
        },
        green: { 400: 'rgb(var(--color-green-400) / <alpha-value>)' },
        // Reaction pills, and the transition between two queued songs
        pill: 'rgb(var(--color-pill) / <alpha-value>)',
        handoff: 'rgb(var(--color-handoff) / <alpha-value>)',
      }
    },
  },
  plugins: [],
}
