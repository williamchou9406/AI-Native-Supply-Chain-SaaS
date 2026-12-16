/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['PingFang SC', '-apple-system', 'BlinkMacSystemFont', 'SF Pro Display', 'Helvetica Neue', 'Arial', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
        accent: 'rgb(var(--accent-rgb) / <alpha-value>)',
        accent2: 'rgb(var(--accent2-rgb) / <alpha-value>)',
        soft: 'rgb(var(--soft-rgb) / <alpha-value>)',
        ren: 'rgb(var(--ren-rgb) / <alpha-value>)',
        chang: 'rgb(var(--chang-rgb) / <alpha-value>)',
        huo: 'rgb(var(--huo-rgb) / <alpha-value>)',
        good: 'rgb(var(--good-rgb) / <alpha-value>)',
        bad: 'rgb(var(--bad-rgb) / <alpha-value>)',
        warn: 'rgb(var(--warn-rgb) / <alpha-value>)',
        surface: 'rgb(var(--surface-rgb) / <alpha-value>)',
        solid: 'rgb(var(--solid-rgb) / <alpha-value>)',
        line: 'rgb(var(--line-rgb) / <alpha-value>)',
        chip: 'rgb(var(--chip-rgb) / <alpha-value>)',
        canvas: 'rgb(var(--bg-rgb) / <alpha-value>)',
        ink: 'rgb(var(--text-rgb) / <alpha-value>)',
        ink2: 'rgb(var(--text2-rgb) / <alpha-value>)',
        ink3: 'rgb(var(--text3-rgb) / <alpha-value>)',
      },
      boxShadow: {
        glass: 'var(--shadow)',
        card: '0 2px 12px rgb(0 0 0 / 0.05)',
      },
      keyframes: {
        float: { '0%,100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-8px)' } },
        blink: { '0%,92%,100%': { transform: 'scaleY(1)' }, '95%': { transform: 'scaleY(0.1)' } },
        livedot: { '0%,100%': { opacity: '1', boxShadow: '0 0 0 0 rgb(var(--good-rgb) / 0.55)' }, '50%': { opacity: '.7', boxShadow: '0 0 0 5px rgb(var(--good-rgb) / 0)' } },
        fadeUp: { from: { opacity: '0', transform: 'translateY(14px)' }, to: { opacity: '1', transform: 'none' } },
        wave: { '0%,100%': { height: '6px' }, '50%': { height: '22px' } },
        pulse: { '0%,100%': { boxShadow: '0 0 0 0 rgb(var(--accent-rgb) / 0.5)' }, '50%': { boxShadow: '0 0 0 14px rgb(var(--accent-rgb) / 0)' } },
      },
      animation: {
        float: 'float 6s cubic-bezier(.22,1,.36,1) infinite',
        blink: 'blink 4.5s infinite',
        livedot: 'livedot 1.6s infinite',
        fadeUp: 'fadeUp .5s cubic-bezier(.22,1,.36,1) both',
        wave: 'wave 1s ease-in-out infinite',
        pulse: 'pulse 1.2s infinite',
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
}
