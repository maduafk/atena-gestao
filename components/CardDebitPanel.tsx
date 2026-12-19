'use client'

import { useCallback, useEffect, useState } from 'react'
import Card from '@/components/ui/Card'
import Button from '@/components/ui/Button'
import Input from '@/components/ui/Input'
import Select from '@/components/ui/Select'
import Modal from '@/components/ui/Modal'
import ConfirmModal from '@/components/ui/ConfirmModal'
import CategoryMeter from '@/components/CategoryMeter'
import { createDebitTransaction, deleteDebitTransaction, updateDebitTransaction } from '@/lib/actions/debit'
import { getCardDebits } from '@/lib/actions/home'
import type { CardDebitView } from '@/lib/home-data'
import { brazilToday, shortDay } from '@/lib/brazil-time'
import { categoryOptions } from '@/lib/categories'
import { formatCurrency } from '@/lib/utils'

type Entry = CardDebitView['entries'][number]

/** O lado débito de um cartão: o que saiu no mês, em quê, e lançar compra nova. */
export default function CardDebitPanel({ cardId, month }: { cardId: string; month: string }) {
  const [data, setData] = useState<CardDebitView | null>(null)
  const [form, setForm] = useState<{ editing: Entry | null } | null>(null)
  const [toDelete, setToDelete] = useState<Entry | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      setData(await getCardDebits(cardId, month))
    } catch {
      setError('Não foi possível carregar os gastos no débito.')
    }
  }, [cardId, month])

  useEffect(() => { setData(null); load() }, [load])

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!form) return
    const values = new FormData(e.currentTarget)
    const input = {
      description: String(values.get('description') || ''),
      amount: String(values.get('amount') || ''),
      date: String(values.get('date') || ''),
      category: String(values.get('category') || 'Outros'),
      cardId,
    }
    setBusy(true)
    setError(null)
    try {
      if (form.editing) await updateDebitTransaction(form.editing.id, input)
      else await createDebitTransaction(input)
      setForm(null)
      load()
    } catch {
      setError('Não foi possível salvar. Confira os campos e tente de novo.')
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!toDelete) return
    setBusy(true)
    try {
      await deleteDebitTransaction(toDelete.id)
      setToDelete(null)
      load()
    } catch {
      setError('Não foi possível excluir.')
    } finally {
      setBusy(false)
    }
  }

  const today = brazilToday()
  const max = Number(data?.byCategory[0]?.amount || 0)

  return (
    <div className="grid lg:grid-cols-3 gap-4 items-start">
      <Card title="Saiu no débito" subtitle="Neste mês, com este cartão">
        <p className="figure text-3xl text-ink dark:text-stone-50">{data ? formatCurrency(data.total) : '…'}</p>
        {data && data.byCategory.length > 0 && (
          <ul className="mt-4 space-y-2.5">
            {data.byCategory.slice(0, 6).map(item => <li key={item.category}><CategoryMeter category={item.category} spent={item.amount} max={max} /></li>)}
          </ul>
        )}
      </Card>

      <Card className="lg:col-span-2" title="Compras no débito" subtitle={data ? `${data.entries.length} no mês` : undefined} action={<Button size="sm" onClick={() => { setError(null); setForm({ editing: null }) }}>+ Compra</Button>}>
        {error && !form && <p className="mb-3 text-sm text-rose-600 dark:text-rose-400">{error}</p>}
        {!data ? (
          <div className="space-y-2">{[0, 1, 2].map(i => <div key={i} className="h-12 rounded-xl bg-stone-100 dark:bg-neutral-800 animate-pulse" />)}</div>
        ) : data.entries.length === 0 ? (
          <p className="py-4 text-sm text-stone-500 dark:text-stone-400">Nenhuma compra no débito neste mês. Elas também entram na Conta, junto com Pix e boletos.</p>
        ) : (
          <ul className="-my-1 divide-y divide-black/[0.05] dark:divide-white/[0.06]">
            {data.entries.map(entry => (
              <li key={entry.id} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-stone-900 dark:text-stone-100">{entry.description}</p>
                  <p className="text-xs text-stone-500 dark:text-stone-400">{entry.category} · {shortDay(entry.date)}</p>
                </div>
                <span className="whitespace-nowrap text-sm font-medium tabular-nums text-stone-900 dark:text-stone-100">{formatCurrency(entry.amount)}</span>
                <button type="button" onClick={() => { setError(null); setForm({ editing: entry }) }} className="text-xs font-medium text-stone-500 hover:text-ink dark:hover:text-stone-100">Editar</button>
                <button type="button" onClick={() => setToDelete(entry)} className="text-xs text-stone-400 hover:text-rose-600" aria-label={`Excluir ${entry.description}`}>✕</button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Modal
        isOpen={Boolean(form)}
        onClose={() => setForm(null)}
        title={form?.editing ? 'Editar compra no débito' : 'Compra no débito'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setForm(null)}>Cancelar</Button>
            <Button type="submit" form="card-debit-form" loading={busy}>{form?.editing ? 'Salvar' : 'Registrar'}</Button>
          </>
        }
      >
        {form && (
          <form id="card-debit-form" key={form.editing?.id || 'novo'} onSubmit={submit} className="space-y-4">
            <Input id="cd-description" name="description" label="Descrição" placeholder="Ex: Padaria, Uber..." defaultValue={form.editing?.description || ''} required />
            <Select id="cd-category" name="category" label="Categoria" defaultValue={form.editing?.category || 'Outros'} options={categoryOptions(form.editing?.category)} />
            <Input id="cd-amount" name="amount" type="number" step="0.01" min="0.01" label="Valor" placeholder="0.00" defaultValue={form.editing?.amount || ''} required />
            <Input id="cd-date" name="date" type="date" label="Data" defaultValue={form.editing?.date || (month === today.slice(0, 7) ? today : `${month}-01`)} required />
            {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
          </form>
        )}
      </Modal>

      <ConfirmModal isOpen={Boolean(toDelete)} onClose={() => setToDelete(null)} onConfirm={remove} title="Excluir compra" message={toDelete ? `Excluir "${toDelete.description}"?` : ''} confirmText="Excluir" loading={busy} />
    </div>
  )
}
