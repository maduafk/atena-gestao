import { formatCurrency } from '@/lib/utils'

/** Uma categoria: com limite a barra mostra quanto dele já foi; sem limite, compara com a maior categoria. */
export default function CategoryMeter({ category, spent, limit, max }: { category: string; spent: string; limit?: string | null; max: number }) {
  const value = Number(spent)
  const cap = Number(limit || 0)
  const ratio = cap > 0 ? value / cap : max > 0 ? value / max : 0
  const over = cap > 0 && value > cap
  const near = cap > 0 && !over && ratio >= 0.8
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="truncate text-stone-700 dark:text-stone-200">{category}</span>
        <span className="whitespace-nowrap tabular-nums font-medium text-stone-900 dark:text-stone-100">
          {formatCurrency(spent)}
          {cap > 0 && <span className="font-normal text-stone-500 dark:text-stone-400"> de {formatCurrency(cap)}</span>}
        </span>
      </div>
      <div className="mt-1 h-1.5 rounded-full bg-stone-100 dark:bg-neutral-800 overflow-hidden">
        <div className={`h-full rounded-full ${over ? 'bg-rose-500' : near ? 'bg-amber-500' : 'bg-primary-600 dark:bg-primary-400'}`} style={{ width: `${Math.min(ratio, 1) * 100}%` }} />
      </div>
      {over && <p className="mt-1 text-xs font-medium text-stone-700 dark:text-stone-200"><span aria-hidden="true">🙀</span> Passou {formatCurrency(value - cap)} do limite</p>}
      {near && <p className="mt-1 text-xs text-stone-600 dark:text-stone-300"><span aria-hidden="true">👀</span> Só restam {formatCurrency(cap - value)}</p>}
    </div>
  )
}
