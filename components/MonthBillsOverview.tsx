import Link from 'next/link'
import Card, { EmptyState } from '@/components/ui/Card'
import { MonthBills } from '@/lib/actions/reconcile'
import { formatCurrency, formatMonthDisplay, parseStatementMonth } from '@/lib/utils'

function shortDate(key: string) {
  const [, m, d] = key.split('-')
  return `${d}/${m}`
}

/** A fatura do mês de todos os cartões somados, pelo que já está lançado. */
export default function MonthBillsOverview({ bills }: { bills: MonthBills }) {
  const monthLabel = formatMonthDisplay(parseStatementMonth(bills.month))
  if (bills.cards.length === 0) {
    return (
      <Card>
        <EmptyState title={`Nada lançado nas faturas de ${monthLabel}`} text="Quando houver compras nos cartões neste mês, a soma de todas as faturas aparece aqui." />
      </Card>
    )
  }

  const total = Number(bills.total)
  const maxCategory = Number(bills.categories[0]?.amount || 0)

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Total das faturas" value={bills.total} hint={`${bills.cards.length} cartão(ões)`} />
        <Stat label="De outras pessoas" value={bills.loans} negative hint={`${bills.people.length} pessoa(s) · empréstimos`} tone="text-amber-600 dark:text-amber-400" />
        <Stat label="Seu gasto" value={bills.mine} hint={`${total > 0 ? Math.round((Number(bills.mine) / total) * 100) : 0}% das faturas`} tone="text-primary-700 dark:text-primary-300" strong />
        <Stat label="Falta pagar" value={bills.open} hint={`já pago ${formatCurrency(bills.paid)}`} tone={Number(bills.open) > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'} />
      </div>

      <Card title={`Faturas de ${monthLabel}`} subtitle="Pelo que está lançado em cada cartão" padding={false}>
        <div className="overflow-x-auto">
          <table className="table-clean">
            <thead>
              <tr>
                <th>Cartão</th>
                <th>Vence</th>
                <th className="!text-right">Total</th>
                <th className="!text-right">Outras pessoas</th>
                <th className="!text-right">Seu</th>
                <th className="!text-right">Pago</th>
                <th className="!text-right">Falta</th>
              </tr>
            </thead>
            <tbody>
              {bills.cards.map(card => (
                <tr key={card.cardId}>
                  <td className="whitespace-nowrap">
                    <Link href={`/cards/${card.cardId}?month=${bills.month}`} className="inline-flex items-center gap-2 font-medium text-stone-900 dark:text-stone-100 hover:underline">
                      <span className="h-3.5 w-5 rounded ring-1 ring-inset ring-black/10 dark:ring-white/15" style={{ backgroundColor: card.color }} aria-hidden="true" />
                      {card.name}
                    </Link>
                  </td>
                  <td className="tabular-nums text-stone-500 dark:text-stone-400">{shortDate(card.dueDate)}</td>
                  <td className="text-right tabular-nums font-medium">{formatCurrency(card.total)}</td>
                  <td className="text-right tabular-nums text-amber-600 dark:text-amber-400">{Number(card.loans) > 0 ? `− ${formatCurrency(card.loans)}` : '—'}</td>
                  <td className="text-right tabular-nums text-primary-700 dark:text-primary-300">{formatCurrency(card.mine)}</td>
                  <td className="text-right tabular-nums text-emerald-600 dark:text-emerald-400">{formatCurrency(card.paid)}</td>
                  <td className={`text-right tabular-nums font-medium ${Number(card.open) > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                    {Number(card.open) > 0 ? formatCurrency(card.open) : 'Pago'}
                  </td>
                </tr>
              ))}
            </tbody>
            {bills.cards.length > 1 && (
              <tfoot>
                <tr className="font-semibold">
                  <td colSpan={2}>Todos os cartões</td>
                  <td className="text-right tabular-nums">{formatCurrency(bills.total)}</td>
                  <td className="text-right tabular-nums text-amber-600 dark:text-amber-400">{Number(bills.loans) > 0 ? `− ${formatCurrency(bills.loans)}` : '—'}</td>
                  <td className="text-right tabular-nums text-primary-700 dark:text-primary-300">{formatCurrency(bills.mine)}</td>
                  <td className="text-right tabular-nums text-emerald-600 dark:text-emerald-400">{formatCurrency(bills.paid)}</td>
                  <td className="text-right tabular-nums">{formatCurrency(bills.open)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </Card>

      <div className="grid lg:grid-cols-2 gap-4 items-start">
        <Card title="De outras pessoas" subtitle="Empréstimos nas faturas deste mês" padding={false}>
          {bills.people.length === 0 ? (
            <p className="px-5 pb-5 text-sm text-stone-500 dark:text-stone-400">Nenhum empréstimo nas faturas deste mês.</p>
          ) : (
            <ul className="px-5 pb-4 divide-y divide-black/[0.05] dark:divide-white/[0.06]">
              {bills.people.map(person => (
                <li key={person.name} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span className="text-stone-800 dark:text-stone-100">{person.name} <span className="text-xs text-stone-400">· {person.items} item(ns)</span></span>
                  <span className="font-medium tabular-nums text-amber-600 dark:text-amber-400">{formatCurrency(person.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Com o que você gastou" subtitle="Só o que é seu, todos os cartões" padding={false}>
          {bills.categories.length === 0 ? (
            <p className="px-5 pb-5 text-sm text-stone-500 dark:text-stone-400">Nada seu nas faturas deste mês.</p>
          ) : (
            <ul className="px-5 pb-5 space-y-2.5">
              {bills.categories.map(item => (
                <li key={item.category}>
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="text-stone-700 dark:text-stone-200">{item.category}</span>
                    <span className="font-medium tabular-nums text-stone-900 dark:text-stone-100">{formatCurrency(item.amount)}</span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-stone-100 dark:bg-neutral-800 overflow-hidden">
                    <div className="h-full rounded-full bg-primary-600 dark:bg-primary-400" style={{ width: `${maxCategory > 0 ? (Number(item.amount) / maxCategory) * 100 : 0}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  )
}

function Stat({ label, value, hint, tone = 'text-stone-900 dark:text-stone-50', strong = false, negative = false }: { label: string; value: string; hint?: string; tone?: string; strong?: boolean; negative?: boolean }) {
  return (
    <div className={`rounded-2xl border p-4 shadow-soft ${strong ? 'bg-primary-50/70 dark:bg-primary-950/30 border-primary-200 dark:border-primary-900/60' : 'bg-white dark:bg-[#131512] border-black/[0.06] dark:border-white/[0.06]'}`}>
      <p className="eyebrow">{label}</p>
      <p className={`mt-1 text-xl sm:text-2xl figure ${tone}`}>{negative && Number(value) > 0 ? `− ${formatCurrency(value)}` : formatCurrency(value)}</p>
      {hint && <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">{hint}</p>}
    </div>
  )
}
