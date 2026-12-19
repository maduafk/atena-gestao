'use client'

import Link from 'next/link'
import Image from 'next/image'
import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { logout } from '@/lib/actions/auth'
import ThemeToggle from './ThemeToggle'
import Tutorial, { TUTORIAL_EVENT } from './Tutorial'

interface NavbarProps {
  isAdmin?: boolean
}

interface NavItem {
  href: string
  label: string
  icon: string
  match?: string[] // outras páginas que ficam dentro desta entrada
}

const ICONS = {
  home: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6',
  chart: 'M11 3.055A9.001 9.001 0 1020.945 13H11V3.055z M20.488 9H15V3.512A9.025 9.025 0 0120.488 9z',
  card: 'M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z',
  account: 'M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z',
  upload: 'M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12',
  people: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z',
  settings: 'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z M15 12a3 3 0 11-6 0 3 3 0 016 0z',
  admin: 'M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z',
  logout: 'M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1',
  more: 'M4 6h16M4 12h16M4 18h16',
  repeat: 'M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15',
  help: 'M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
}

// Poucas entradas: o que é parecido fica junto, com abas dentro da página.
const groups: { title: string; items: NavItem[] }[] = [
  {
    title: 'Dia a dia',
    items: [
      { href: '/', label: 'Início', icon: ICONS.home },
      { href: '/account', label: 'Conta', icon: ICONS.account, match: ['/debit', '/income'] },
      { href: '/cards', label: 'Cartões', icon: ICONS.card },
      { href: '/subscriptions', label: 'Assinaturas', icon: ICONS.repeat },
      { href: '/people', label: 'Cobranças', icon: ICONS.people, match: ['/receivables'] },
    ],
  },
  {
    title: 'Ferramentas',
    items: [
      { href: '/analytics', label: 'Relatórios', icon: ICONS.chart, match: ['/ledger', '/reports'] },
      { href: '/import', label: 'Arquivos do banco', icon: ICONS.upload, match: ['/reconcile'] },
    ],
  },
]

const mobileLeft: NavItem[] = [
  { href: '/', label: 'Início', icon: ICONS.home },
  { href: '/account', label: 'Conta', icon: ICONS.account, match: ['/debit', '/income'] },
]
const mobileRight: NavItem[] = [
  { href: '/cards', label: 'Cartões', icon: ICONS.card },
]
const importItem: NavItem = { href: '/import', label: 'Importar', icon: ICONS.upload, match: ['/reconcile'] }

function matches(pathname: string, href: string) {
  return pathname === href || (href !== '/' && pathname.startsWith(href))
}

function isActive(pathname: string, item: NavItem) {
  return matches(pathname, item.href) || (item.match ?? []).some(href => matches(pathname, href))
}

function Icon({ d, className = 'w-5 h-5', strokeWidth = 1.9 }: { d: string; className?: string; strokeWidth?: number }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      {d.split(' M').map((part, index) => (
        <path key={index} strokeLinecap="round" strokeLinejoin="round" strokeWidth={strokeWidth} d={index === 0 ? part : `M${part}`} />
      ))}
    </svg>
  )
}

function Wordmark({ className = 'h-5' }: { className?: string }) {
  return (
    <>
      <Image src="/brand/wordmark.png" alt="Cash.exe" width={800} height={194} className={`${className} w-auto dark:hidden`} priority />
      <Image src="/brand/wordmark-white.png" alt="Cash.exe" width={800} height={194} className={`${className} w-auto hidden dark:block`} priority />
    </>
  )
}

function NavLink({ item, pathname, onClick }: { item: NavItem; pathname: string; onClick?: () => void }) {
  const active = isActive(pathname, item)
  return (
    <Link
      href={item.href}
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`group flex items-center gap-3 px-3 py-2 rounded-xl text-[13.5px] font-medium ${
        active
          ? 'bg-ink text-white shadow-soft dark:bg-white/[0.09]'
          : 'text-stone-600 dark:text-stone-400 hover:bg-black/[0.04] dark:hover:bg-white/[0.05] hover:text-ink dark:hover:text-stone-100'
      }`}
    >
      <span className={active ? 'text-primary-400' : 'text-stone-400 group-hover:text-ink dark:text-stone-500 dark:group-hover:text-stone-200'}>
        <Icon d={item.icon} />
      </span>
      {item.label}
      {active && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-primary-400" aria-hidden="true" />}
    </Link>
  )
}

function Footer({ isAdmin, pathname, onNavigate, onHelp }: { isAdmin: boolean; pathname: string; onNavigate?: () => void; onHelp: () => void }) {
  return (
    <div className="space-y-1">
      <button
        type="button"
        onClick={onHelp}
        className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-[13.5px] font-medium text-stone-600 dark:text-stone-400 hover:bg-black/[0.04] dark:hover:bg-white/[0.05] hover:text-ink dark:hover:text-stone-100"
      >
        <span className="text-stone-400 dark:text-stone-500"><Icon d={ICONS.help} /></span>
        Como usar
      </button>
      {isAdmin && <NavLink item={{ href: '/admin/users', label: 'Usuários', icon: ICONS.admin }} pathname={pathname} onClick={onNavigate} />}
      <NavLink item={{ href: '/settings', label: 'Configurações', icon: ICONS.settings }} pathname={pathname} onClick={onNavigate} />
      <div className="flex items-center gap-1">
        <form action={logout} className="flex-1">
          <button
            type="submit"
            className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-[13.5px] font-medium text-stone-600 dark:text-stone-400 hover:bg-rose-50 dark:hover:bg-rose-900/20 hover:text-rose-600 dark:hover:text-rose-400"
          >
            <Icon d={ICONS.logout} />
            Sair
          </button>
        </form>
        <ThemeToggle />
      </div>
    </div>
  )
}

function BottomLink({ item, pathname }: { item: NavItem; pathname: string }) {
  const active = isActive(pathname, item)
  return (
    <Link
      href={item.href}
      aria-current={active ? 'page' : undefined}
      className="flex flex-col items-center gap-0.5 py-1.5 text-[10.5px] font-semibold"
    >
      <span className={`flex h-8 w-12 items-center justify-center rounded-full ${active ? 'bg-primary-400 text-ink' : 'text-stone-500 dark:text-stone-400'}`}>
        <Icon d={item.icon} />
      </span>
      <span className={active ? 'text-ink dark:text-stone-50' : 'text-stone-500 dark:text-stone-400'}>{item.label}</span>
    </Link>
  )
}

export default function Navbar({ isAdmin = false }: NavbarProps) {
  const pathname = usePathname()
  const [moreOpen, setMoreOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)

  useEffect(() => {
    setMoreOpen(false)
  }, [pathname])

  // Qualquer tela pode abrir o tutorial (ex.: no primeiro acesso).
  useEffect(() => {
    const open = () => setHelpOpen(true)
    window.addEventListener(TUTORIAL_EVENT, open)
    return () => window.removeEventListener(TUTORIAL_EVENT, open)
  }, [])

  const openHelp = () => { setMoreOpen(false); setHelpOpen(true) }
  const importActive = isActive(pathname, importItem)
  const mobileMoreActive = ![...mobileLeft, ...mobileRight].some(item => isActive(pathname, item)) && !importActive

  return (
    <>
      {/* Menu lateral (computador) */}
      <aside className="app-sidebar hidden lg:flex fixed inset-y-0 left-0 z-40 w-64 flex-col border-r border-black/[0.06] dark:border-white/[0.06] bg-white/75 dark:bg-[#0d0e0c]/85 backdrop-blur-xl">
        <Link href="/" className="flex items-center gap-2.5 px-5 h-[4.75rem] shrink-0" aria-label="Cash.exe, início">
          <Image src="/brand/icon.png" alt="" width={44} height={44} className="h-11 w-11 -rotate-6" priority />
          <Wordmark className="h-6" />
        </Link>
        <nav className="flex-1 overflow-y-auto px-3 pb-3 space-y-5" aria-label="Principal">
          {groups.map(group => (
            <div key={group.title}>
              <p className="eyebrow px-3 mb-1.5 !text-stone-400 dark:!text-stone-500">{group.title}</p>
              <div className="space-y-0.5">
                {group.items.map(item => <NavLink key={item.href} item={item} pathname={pathname} />)}
              </div>
            </div>
          ))}
        </nav>
        <div className="px-3 py-3 border-t border-black/[0.06] dark:border-white/[0.06]">
          <Footer isAdmin={isAdmin} pathname={pathname} onHelp={openHelp} />
        </div>
      </aside>

      {/* Barra de cima (celular e tablet) */}
      <header className="lg:hidden sticky top-0 z-40 bg-[#f4f4f0]/80 dark:bg-[#0a0b09]/80 backdrop-blur-xl border-b border-black/[0.06] dark:border-white/[0.06]">
        <div className="flex items-center justify-between h-14 px-4">
          <Link href="/" className="flex items-center gap-2" aria-label="Cash.exe, início">
            <Image src="/brand/icon.png" alt="" width={36} height={36} className="h-9 w-9 -rotate-6" priority />
            <Wordmark className="h-[18px]" />
          </Link>
          <ThemeToggle />
        </div>
      </header>

      {/* Barra de baixo (celular e tablet) */}
      <nav
        className="lg:hidden fixed inset-x-3 bottom-[calc(0.6rem+env(safe-area-inset-bottom))] z-40 rounded-[1.4rem] border border-black/[0.06] dark:border-white/[0.08] bg-white/85 dark:bg-[#151714]/85 backdrop-blur-xl shadow-soft-lg"
        aria-label="Principal"
      >
        <div className="grid grid-cols-5 items-center max-w-xl mx-auto px-1 py-1">
          {mobileLeft.map(item => <BottomLink key={item.href} item={item} pathname={pathname} />)}

          {/* Botão do meio: importar o arquivo do banco */}
          <Link href="/import" aria-current={importActive ? 'page' : undefined} className="flex flex-col items-center gap-0.5 py-1.5 text-[10.5px] font-semibold">
            <span className={`flex h-9 w-14 items-center justify-center rounded-2xl shadow-soft ${importActive ? 'bg-primary-400 text-ink' : 'bg-ink text-primary-400 dark:bg-primary-400 dark:text-ink'}`}>
              <Icon d={ICONS.upload} className="w-5 h-5" strokeWidth={2.2} />
            </span>
            <span className={importActive ? 'text-ink dark:text-stone-50' : 'text-stone-500 dark:text-stone-400'}>Importar</span>
          </Link>

          {mobileRight.map(item => <BottomLink key={item.href} item={item} pathname={pathname} />)}

          <button type="button" onClick={() => setMoreOpen(true)} className="flex flex-col items-center gap-0.5 py-1.5 text-[10.5px] font-semibold">
            <span className={`flex h-8 w-12 items-center justify-center rounded-full ${mobileMoreActive ? 'bg-primary-400 text-ink' : 'text-stone-500 dark:text-stone-400'}`}>
              <Icon d={ICONS.more} />
            </span>
            <span className={mobileMoreActive ? 'text-ink dark:text-stone-50' : 'text-stone-500 dark:text-stone-400'}>Mais</span>
          </button>
        </div>
      </nav>

      {moreOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex items-end bg-black/40 dark:bg-black/60 backdrop-blur-sm animate-fade-in" onMouseDown={(e) => e.target === e.currentTarget && setMoreOpen(false)}>
          <div className="w-full rounded-t-[1.75rem] border-t border-black/[0.06] dark:border-white/[0.08] bg-white dark:bg-[#151714] shadow-soft-lg p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] max-h-[85vh] overflow-y-auto animate-sheet-up">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-stone-300 dark:bg-neutral-700" />
            <div className="space-y-4">
              {groups.map(group => (
                <div key={group.title}>
                  <p className="eyebrow px-3 mb-1">{group.title}</p>
                  <div className="grid grid-cols-2 gap-1">
                    {group.items.map(item => <NavLink key={item.href} item={item} pathname={pathname} onClick={() => setMoreOpen(false)} />)}
                  </div>
                </div>
              ))}
              <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.06]">
                <Footer isAdmin={isAdmin} pathname={pathname} onNavigate={() => setMoreOpen(false)} onHelp={openHelp} />
              </div>
            </div>
          </div>
        </div>
      )}

      <Tutorial isOpen={helpOpen} onClose={() => setHelpOpen(false)} />
    </>
  )
}
