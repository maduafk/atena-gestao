import Link from 'next/link'
import Card from '@/components/ui/Card'
import type { UpcomingItem } from '@/lib/plan-data'
import { friendlyDay } from '@/lib/brazil-time'
import { formatCurrency } from '@/lib/utils'

const SHOWN = 5

/** O que ainda entra e sai nos próximos 30 dias. */
export default function UpcomingCard({ items, today }: { items: UpcomingItem[]; today: string }) {
  const out = items.filter(item => item.kind !== 'in').reduce((sum, item) => sum - Number(item.amount), 0)
  const row = (item: UpcomingItem, index: number) => (
    <li key={`${item.date}-${item.label}-${index}`} className="flex items-center gap-3 py-2.5">
      <span className="w-[4.6rem] shrink-0 text-xs tabular-nums text-stone-500 dark:text-stone-400">{friendlyDay(item.date, today)}</span>
      <span className="min-w-0 flex-1 truncate text-sm text-stone-800 dark:text-stone-100">{item.label}</span>
      <span className={`whitespace-nowrap text-sm font-medium tabular-nums ${item.kind === 'in' ? 'text-emerald-600 dark:text-emerald-400' : 'text-stone-900 dark:text-stone-100'}`}>
        {item.kind === 'in' ? '+' : '−'} {formatCurrency(Math.abs(Number(item.amount)))}
      </span>
    </li>
  )
  return (
    <Card
      title="Vem por aí"
      subtitle={items.length > 0 ? `Próximos 30 dias · ${formatCurrency(out)} para sair` : 'Próximos 30 dias'}
      action={<Link href="/account#fixas" className="text-sm font-medium text-primary-600 dark:text-primary-400">Contas fixas →</Link>}
    >
      {items.length === 0 ? (
        <p className="text-sm text-stone-500 dark:text-stone-400">
          Nada marcado. Cadastre salário, aluguel e internet em <Link href="/account#fixas" className="font-medium text-primary-700 dark:text-primary-400 hover:underline">contas fixas</Link> e eles aparecem aqui antes da data.
        </p>
      ) : (
        <>
          <ul className="-my-1 divide-y divide-black/[0.05] dark:divide-white/[0.06]">{items.slice(0, SHOWN).map(row)}</ul>
          {items.length > SHOWN && (
            <details className="group mt-1">
              <summary className="cursor-pointer list-none pt-2 text-sm font-medium text-primary-600 dark:text-primary-400 group-open:hidden">Ver mais {items.length - SHOWN}</summary>
              <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06] border-t border-black/[0.05] dark:border-white/[0.06]">{items.slice(SHOWN).map(row)}</ul>
            </details>
          )}
        </>
      )}
    </Card>
  )
}
