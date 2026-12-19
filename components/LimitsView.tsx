'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Card from '@/components/ui/Card'
import Button from '@/components/ui/Button'
import Input from '@/components/ui/Input'
import Select from '@/components/ui/Select'
import Modal from '@/components/ui/Modal'
import CategoryMeter from '@/components/CategoryMeter'
import { saveCategoryLimit } from '@/lib/actions/limits'
import type { CategoryLimitView } from '@/lib/category-data'
import { SPENDING_CATEGORIES } from '@/lib/categories'
import { formatCurrency } from '@/lib/utils'

/** Limite de gasto por categoria, com o que já saiu no mês. */
export default function LimitsView({ items }: { items: CategoryLimitView[] }) {
  const router = useRouter()
  const [editing, setEditing] = useState<CategoryLimitView | 'novo' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const free = SPENDING_CATEGORIES.filter(category => !items.some(item => item.limit && item.category === category))

  const save = async (category: string, value: string) => {
    setBusy(true)
    setError(null)
    const result: { error?: string } = await saveCategoryLimit(category, value).catch(() => ({ error: 'Não foi possível salvar. Tente de novo.' }))
    setBusy(false)
    if (result.error) return setError(result.error)
    setEditing(null)
    router.refresh()
  }
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    save(String(data.get('category') || ''), String(data.get('amount') || ''))
  }
  const current = editing && editing !== 'novo' ? editing : null
  // Sem limite, a barra compara com a maior categoria do mês.
  const max = Math.max(...items.map(item => Number(item.spent)), 0)

  return (
    <Card
      title="Limite por categoria"
      subtitle="Vale todo mês, somando débito e cartão"
      action={<Button size="sm" onClick={() => { setError(null); setEditing('novo') }}>+ Limite</Button>}
    >
      {items.length === 0 ? (
        <p className="text-sm text-stone-500 dark:text-stone-400">Escolha uma categoria e quanto quer gastar nela no mês. Ex: Restaurantes e delivery, R$ 200.</p>
      ) : (
        <ul className="space-y-4">
          {items.map(item => (
            <li key={item.category} className="flex items-center gap-4">
              <div className="min-w-0 flex-1">
                <CategoryMeter category={item.category} spent={item.spent} limit={item.limit} max={max} />
                {item.average && <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">Média dos últimos meses: {formatCurrency(item.average)}</p>}
              </div>
              <Button size="sm" className="w-24 shrink-0" variant={item.limit ? 'ghost' : 'secondary'} onClick={() => { setError(null); setEditing(item) }}>{item.limit ? 'Mudar' : 'Pôr limite'}</Button>
            </li>
          ))}
        </ul>
      )}

      <Modal
        isOpen={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={current ? `Limite de ${current.category}` : 'Novo limite'}
        footer={
          <>
            {current?.limit && <Button variant="ghost" className="mr-auto !text-rose-600 dark:!text-rose-400" disabled={busy} onClick={() => save(current.category, '')}>Tirar limite</Button>}
            <Button variant="secondary" onClick={() => setEditing(null)}>Cancelar</Button>
            <Button type="submit" form="limit-form" loading={busy}>Salvar</Button>
          </>
        }
      >
        {editing && (
          <form id="limit-form" onSubmit={submit} className="space-y-4">
            {current
              ? <input type="hidden" name="category" value={current.category} />
              : <Select id="limit-category" name="category" label="Categoria" options={free.map(category => ({ value: category, label: category }))} />}
            <Input
              id="limit-amount" name="amount" type="number" step="0.01" min="0.01" label="Gastar no máximo, por mês" placeholder="0.00" autoFocus required
              defaultValue={current?.limit || ''}
              hint={current?.average ? `Você costuma gastar ${formatCurrency(current.average)}` : undefined}
            />
            {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
          </form>
        )}
      </Modal>
    </Card>
  )
}
