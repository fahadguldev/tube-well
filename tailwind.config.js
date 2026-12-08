/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: '#F3EFE6',
        ink: { DEFAULT: '#17261E', soft: '#4A5A50', mute: '#7D8A80' },
        field: { 50: '#E8F3EC', 100: '#D2E8DA', 500: '#23804D', 600: '#1C6B40', 700: '#155433', 900: '#0C3320' },
        water: { 50: '#E3F4F8', 400: '#22A6C4', 500: '#0E8AA8', 600: '#0B6F88', 800: '#08465A', 900: '#062F3D' },
        wheat: { 100: '#FBF0D2', 400: '#E7B74A', 600: '#B4861E' },
        owe: { 50: '#FDECEA', 600: '#C0322A', 700: '#A02621' },
        adv: { 50: '#E8EEFD', 600: '#2851C8' },
        line: '#E4DED1',
      },
      fontFamily: {
        sans: ['Manrope', 'system-ui', 'Roboto', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(23,38,30,.06), 0 4px 14px rgba(23,38,30,.06)',
        lift: '0 10px 30px rgba(23,38,30,.18)',
      },
      keyframes: {
        wave: { '0%': { transform: 'translateX(0)' }, '100%': { transform: 'translateX(-50%)' } },
        rise: { '0%': { transform: 'translateY(100%)' }, '100%': { transform: 'translateY(0)' } },
        fade: { '0%': { opacity: 0 }, '100%': { opacity: 1 } },
        pop: { '0%': { transform: 'translateY(12px)', opacity: 0 }, '100%': { transform: 'translateY(0)', opacity: 1 } },
      },
      animation: {
        wave: 'wave 6s linear infinite',
        'wave-slow': 'wave 10s linear infinite',
        rise: 'rise .22s cubic-bezier(.2,.8,.2,1)',
        fade: 'fade .18s ease-out',
        pop: 'pop .22s cubic-bezier(.2,.8,.2,1)',
      },
    },
  },
  plugins: [],
};
