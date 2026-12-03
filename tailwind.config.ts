import type { Config } from 'tailwindcss'

const config: Config = {
  content: [
    './pages/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Verde da nota do Cash.exe. 400 é o verde da logo; 600+ servem para texto e fundo com letra branca.
        primary: {
          50: '#f3fbec',
          100: '#e3f6d3',
          200: '#c8edaa',
          300: '#a6e27e',
          400: '#7ed957',
          500: '#5fc23a',
          600: '#2d8419',
          700: '#256b16',
          800: '#1f5615',
          900: '#1b4714',
          950: '#0b2707',
        },
        // Preto do contorno da logo
        ink: '#141414',
        paper: '#f4f4f0',
        dark: {
          50: '#f7f7f7',
          100: '#e3e3e3',
          200: '#c8c8c8',
          300: '#a4a4a4',
          400: '#818181',
          500: '#666666',
          600: '#515151',
          700: '#434343',
          800: '#383838',
          900: '#1a1a1a',
          950: '#0d0d0d',
        },
      },
      fontFamily: {
        sans: ['var(--font-body)', 'system-ui', 'sans-serif'],
        display: ['var(--font-display)', 'var(--font-body)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'monospace'],
      },
      borderRadius: {
        '4xl': '2rem',
      },
      boxShadow: {
        // Sombras suaves, em camadas (contato + profundidade)
        soft: '0 1px 2px rgb(20 20 20 / 0.04), 0 2px 10px -4px rgb(20 20 20 / 0.07)',
        'soft-lg': '0 1px 2px rgb(20 20 20 / 0.05), 0 18px 40px -18px rgb(20 20 20 / 0.28)',
        press: '0 1px 1px rgb(20 20 20 / 0.06)',
        glow: '0 0 0 1px rgb(126 217 87 / 0.35), 0 8px 24px -8px rgb(126 217 87 / 0.55)',
      },
    },
  },
  plugins: [],
}
export default config
