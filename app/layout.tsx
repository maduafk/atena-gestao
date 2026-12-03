import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import './globals.css'

// Fontes guardadas no projeto (variáveis: um arquivo serve para todos os pesos).
const body = localFont({ src: './fonts/inter.woff2', weight: '100 900', display: 'swap', variable: '--font-body' })
const display = localFont({ src: './fonts/space-grotesk.woff2', weight: '300 700', display: 'swap', variable: '--font-display' })
const mono = localFont({ src: './fonts/jetbrains-mono.woff2', weight: '100 800', display: 'swap', variable: '--font-mono' })

export const metadata: Metadata = {
  title: 'Cash.exe',
  description: 'Cartões, gastos, cobranças, assinaturas e análises',
  applicationName: 'Cash.exe',
  appleWebApp: { capable: true, title: 'Cash.exe', statusBarStyle: 'default' },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ededea' },
    { media: '(prefers-color-scheme: dark)', color: '#0e0f0d' },
  ],
}

// Aplica o tema salvo antes de pintar a tela, sem piscar branco no modo escuro.
const themeScript = `try{var t=localStorage.getItem('theme');if(t==='dark'||(!t&&window.matchMedia('(prefers-color-scheme: dark)').matches)){document.documentElement.classList.add('dark')}}catch(e){}`

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="pt-BR" suppressHydrationWarning className={`${body.variable} ${display.variable} ${mono.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="font-sans app-shell antialiased">
        {children}
      </body>
    </html>
  )
}
