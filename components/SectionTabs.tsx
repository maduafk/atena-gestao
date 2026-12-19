import Link from 'next/link'

interface Tab {
  href: string
  label: string
  keepsMonth?: boolean // a página aceita ?month=
}

// Páginas parecidas ficam juntas numa entrada só do menu, com abas no topo.
export const SECTIONS = {
  account: [
    { href: '/account', label: 'Movimentos', keepsMonth: true },
    { href: '/account/goals', label: 'Cofrinhos' },
    { href: '/account/limits', label: 'Limites', keepsMonth: true },
  ],
  reports: [
    { href: '/analytics', label: 'Análises', keepsMonth: true },
    { href: '/ledger', label: 'Planilha', keepsMonth: true },
    { href: '/reports', label: 'Ano' },
  ],
  people: [
    { href: '/people', label: 'Cobranças', keepsMonth: true },
    { href: '/receivables', label: 'A receber' },
  ],
  files: [
    { href: '/import', label: 'Importar extrato' },
    { href: '/reconcile', label: 'Conferir fatura', keepsMonth: true },
  ],
} satisfies Record<string, Tab[]>

export default function SectionTabs({ section, current, month }: { section: keyof typeof SECTIONS; current: string; month?: string }) {
  const tabs: Tab[] = SECTIONS[section]
  return (
    <nav className="mb-5 -mt-1 flex gap-1 overflow-x-auto rounded-xl bg-black/[0.04] dark:bg-white/[0.05] p-1 w-fit max-w-full" aria-label="Seções">
      {tabs.map(tab => {
        const active = tab.href === current
        const href = tab.keepsMonth && month ? `${tab.href}?month=${month}` : tab.href
        return (
          <Link
            key={tab.href}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={`whitespace-nowrap rounded-lg px-3.5 py-1.5 text-sm font-medium ${
              active
                ? 'bg-white dark:bg-neutral-800 text-ink dark:text-stone-50 shadow-sm'
                : 'text-stone-500 dark:text-stone-400 hover:text-ink dark:hover:text-stone-100'
            }`}
          >
            {tab.label}
          </Link>
        )
      })}
    </nav>
  )
}
