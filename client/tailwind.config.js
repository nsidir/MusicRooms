/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./app/**/*.{js,jsx,ts,tsx}", "./components/**/*.{js,jsx,ts,tsx}"],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      colors: {
        primary: '#FF3366',
        dark: '#121212',
        surface: '#1E1E1E',
        secondary: '#888888'
      }
    },
  },
  plugins: [],
}
