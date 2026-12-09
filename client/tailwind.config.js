/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./app/**/*.{js,jsx,ts,tsx}", "./components/**/*.{js,jsx,ts,tsx}"],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      // primary / dark / surface come from CSS variables (defaults in global.css)
      // so a room can apply its palette (systems/room/settings.ts → paletteVars)
      colors: {
        primary: 'rgb(var(--color-primary) / <alpha-value>)',
        dark: 'rgb(var(--color-dark) / <alpha-value>)',
        surface: 'rgb(var(--color-surface) / <alpha-value>)',
        secondary: '#888888'
      }
    },
  },
  plugins: [],
}
