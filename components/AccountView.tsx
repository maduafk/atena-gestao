'use client'

import { useEffect, useMemo, useState } from 'react'
import Card from '@/components/ui/Card'
import Button from '@/components/ui/Button'
import Input from '@/components/ui/Input'
import Modal from '@/components/ui/Modal'
import ConfirmModal from '@/components/ui/ConfirmModal'
import Select from '@/components/ui/Select'
import RecurringPanel from '@/components/RecurringPanel'
import { INCOME_CATEGORIES, SPENDING_CATEGORIES } from '@/lib/categories'
import { getDebitCards } from '@/lib/actions/cards'
import { createDebitTransaction, deleteDebitTransaction, getDebitTransactions, updateDebitTransaction } from '@/lib/actions/debit'
import { createIncomeTransaction, deleteIncomeTransaction, getIncomeTransactions, updateIncomeTransaction } from '@/lib/actions/income'
import { formatCurrency } from '@/lib/utils'

export type AccountTab = 'tudo' | 'entradas' | 'saidas'
type Kind = 'income' | 'debit'

interface Entry {
  id: string
  kind: Kind
  description: string
  category: string
  amount: string
  date: Date
  cardId?: string | null
  cardName?: string | null
}

const KIND = {
  income: { label: 'Entrada', title: 'receita', categories: INCOME_CATEGORIES, sign: '+', tone: 'text-emerald-600 dark:text-emerald-400', icon: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' },
  debit: { label: 'Saída', title: 'gasto no débito', categories: SPENDING_CATEGORIES, sign: '−', tone: 'text-rose-600 dark:text-rose-400', icon: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300' },
} as const

/** Receitas e gastos no débito do mês, numa tela só. */
export default function AccountView({ month, initialTab, hasCredit = true }: { month: string; initialTab: AccountTab; hasCredit?: boolean }) {
  const [tab, setTab] = useState<AccountTab>(initialTab)
  const [entries, setEntries] = useState<Entry[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [form, setForm] = useState<{ kind: Kind; editing: Entry | null } | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [toDelete, setToDelete] = useState<Entry | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [debitCards, setDebitCards] = useState<{ id: string; name: string }[]>([])

  const load = async () => {
    setLoadError(null)
    try {
      // Uma depois da outra: as duas lançam os fixos do mês antes de listar.
      const debits = await getDebitTransactions(month)
      const incomes = await getIncomeTransactions(month)
      setEntries([
        ...incomes.map(item => ({ ...item, kind: 'income' as const })),
        ...debits.map(item => ({ ...item, kind: 'debit' as const })),
      ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()))
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Erro ao carregar')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    setLoading(true)
    load()
  }, [month])

  useEffect(() => {
    getDebitCards().then(setDebitCards).catch(() => undefined)
  }, [])

  const totals = useMemo(() => {
    const income = entries.filter(e => e.kind === 'income').reduce((sum, e) => sum + Number(e.amount), 0)
    const debit = entries.filter(e => e.kind === 'debit').reduce((sum, e) => sum + Number(e.amount), 0)
    return { income, debit, diff: income - debit }
  }, [entries])

  const visible = entries.filter(e => tab === 'tudo' || (tab === 'entradas' ? e.kind === 'income' : e.kind === 'debit'))

  const openForm = (kind: Kind, editing: Entry | null = null) => {
    setFormError(null)
    setForm({ kind, editing })
  }

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!form) return
    setFormError(null)
    setSaving(true)
    const data = new FormData(e.currentTarget)
    const input = {
      description: String(data.get('description') || ''),
      amount: String(data.get('amount') || ''),
      date: String(data.get('date') || ''),
      category: String(data.get('category') || 'Outros'),
    }
    try {
      if (form.kind === 'income') {
        if (form.editing) await updateIncomeTransaction(form.editing.id, input)
        else await createIncomeTransaction(input)
      } else {
        const debit = { ...input, ...(debitCards.length > 0 ? { cardId: String(data.get('cardId') || '') || null } : {}) }
        if (form.editing) await updateDebitTransaction(form.editing.id, debit)
        else await createDebitTransaction(debit)
      }
      setForm(null)
      load()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao salvar')
    } finally {
      setSaving(false)
    }
  }

  const confirmDelete = async () => {
    if (!toDelete) return
    setDeleting(true)
    try {
      if (toDelete.kind === 'income') await deleteIncomeTransaction(toDelete.id)
      else await deleteDebitTransaction(toDelete.id)
      setToDelete(null)
      load()
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Erro ao excluir')
    } finally {
      setDeleting(false)
    }
  }

  const count = (kind: Kind) => entries.filter(e => e.kind === kind).length

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Entradas" value={totals.income} tone="text-emerald-600 dark:text-emerald-400" />
        <Stat label="Saídas no débito" value={totals.debit} tone="text-rose-600 dark:text-rose-400" />
        <Stat label="Diferença" value={totals.diff} hint={hasCredit ? 'sem as faturas do cartão' : undefined} tone={totals.diff < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-ink dark:text-stone-50'} />
      </div>

      <Card padding={false}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 sm:px-5 pt-4 pb-3">
          <div className="flex gap-1 rounded-xl bg-black/[0.04] dark:bg-white/[0.05] p-1 w-fit" role="tablist">
            {([
              ['tudo', `Tudo (${entries.length})`],
              ['entradas', `Entradas (${count('income')})`],
              ['saidas', `Saídas (${count('debit')})`],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={tab === value}
                onClick={() => setTab(value)}
                className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium ${tab === value ? 'bg-white dark:bg-neutral-800 text-ink dark:text-stone-50 shadow-sm' : 'text-stone-500 dark:text-stone-400 hover:text-ink dark:hover:text-stone-100'}`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => openForm('income')}>+ Entrada</Button>
            <Button onClick={() => openForm('debit')}>+ Saída</Button>
          </div>
        </div>

        {loading ? (
          <div className="space-y-2 px-4 sm:px-5 pb-5">
            {[...Array(4)].map((_, i) => <div key={i} className="h-14 rounded-xl bg-stone-100 dark:bg-neutral-800 animate-pulse" />)}
          </div>
        ) : loadError ? (
          <p className="px-5 pb-5 text-sm text-rose-600 dark:text-rose-400">{loadError}</p>
        ) : visible.length === 0 ? (
          <div className="px-5 pb-8 pt-4 text-center">
            <p className="font-medium text-stone-800 dark:text-stone-100">Nada lançado {tab === 'entradas' ? 'nas entradas' : tab === 'saidas' ? 'nas saídas' : ''} neste mês</p>
            <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">Lance na mão pelos botões acima ou importe o extrato da conta em Arquivos do banco.</p>
          </div>
        ) : (
          <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06] border-t border-black/[0.05] dark:border-white/[0.06]">
            {visible.map(entry => {
              const kind = KIND[entry.kind]
              return (
                <li key={`${entry.kind}-${entry.id}`} className="flex items-center gap-3 px-4 sm:px-5 py-3">
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-base font-semibold ${kind.icon}`} aria-hidden="true">
                    {entry.kind === 'income' ? '↓' : '↑'}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-stone-900 dark:text-stone-100 truncate">{entry.description}</p>
                    <p className="text-xs text-stone-500 dark:text-stone-400">{kind.label} · {entry.category}{entry.cardName ? ` · 💳 ${entry.cardName}` : ''} · {dayLabel(entry.date)}</p>
                  </div>
                  <span className={`font-medium tabular-nums whitespace-nowrap ${kind.tone}`}>{kind.sign} {formatCurrency(entry.amount)}</span>
                  <div className="flex shrink-0">
                    <IconButton title="Editar" onClick={() => openForm(entry.kind, entry)} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                    <IconButton title="Excluir" danger onClick={() => setToDelete(entry)} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Card>

      <span id="fixas" className="block scroll-mt-20" aria-hidden="true" />
      {tab !== 'saidas' && <RecurringPanel kind="income" categories={INCOME_CATEGORIES} title="Entradas fixas" subtitle="Salário e outras entradas que se repetem: entram sozinhas quando o mês abre" />}
      {tab !== 'entradas' && <RecurringPanel kind="debit" categories={SPENDING_CATEGORIES} title="Saídas fixas" subtitle="Aluguel, contas e outras saídas que se repetem: entram sozinhas quando o mês abre" />}

      <Modal
        isOpen={Boolean(form)}
        onClose={() => setForm(null)}
        title={form ? `${form.editing ? 'Editar' : 'Nova'} ${form.kind === 'income' ? 'entrada' : 'saída no débito'}` : ''}
        footer={
          <>
            <Button variant="secondary" onClick={() => setForm(null)}>Cancelar</Button>
            <Button type="submit" form="account-form" loading={saving}>{form?.editing ? 'Salvar' : 'Registrar'}</Button>
          </>
        }
      >
        {form && (
          <form id="account-form" key={`${form.kind}-${form.editing?.id || 'novo'}`} onSubmit={submit} className="space-y-4">
            <Input id="account-description" name="description" label="Descrição" placeholder={form.kind === 'income' ? 'Ex: Salário, Pix recebido...' : 'Ex: Uber, Farmácia...'} defaultValue={form.editing?.description || ''} required />
            <Select
              id="account-category"
              name="category"
              label="Categoria"
              defaultValue={form.editing?.category || KIND[form.kind].categories[KIND[form.kind].categories.length - 1]}
              options={KIND[form.kind].categories.map(category => ({ value: category, label: category }))}
            />
            {form.kind === 'debit' && debitCards.length > 0 && (
              <Select
                id="account-card"
                name="cardId"
                label="Pagou com"
                defaultValue={form.editing?.cardId || ''}
                options={[{ value: '', label: 'Pix, boleto ou dinheiro' }, ...debitCards.map(card => ({ value: card.id, label: `Cartão ${card.name}` }))]}
              />
            )}
            <Input id="account-amount" name="amount" type="number" step="0.01" min="0.01" label="Valor" placeholder="0.00" defaultValue={form.editing?.amount || ''} required />
            <Input
              id="account-date"
              name="date"
              type="date"
              label="Data"
              defaultValue={form.editing ? new Date(form.editing.date).toISOString().slice(0, 10) : todayKey()}
              required
            />
            {formError && <div className="rounded-lg bg-rose-50 dark:bg-rose-950/30 p-3 text-sm text-rose-600 dark:text-rose-400">{formError}</div>}
          </form>
        )}
      </Modal>

      <ConfirmModal
        isOpen={Boolean(toDelete)}
        onClose={() => setToDelete(null)}
        onConfirm={confirmDelete}
        title={toDelete?.kind === 'income' ? 'Excluir entrada' : 'Excluir saída'}
        message={toDelete ? `Tem certeza que deseja excluir "${toDelete.description}"?` : ''}
        confirmText="Excluir"
        variant="danger"
        loading={deleting}
      />
    </div>
  )
}

// A data vem do banco como meia-noite UTC: mostra o dia salvo, sem o fuso puxar para o dia anterior.
function dayLabel(date: Date) {
  const d = new Date(date)
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`
}

function todayKey() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function Stat({ label, value, hint, tone }: { label: string; value: number; hint?: string; tone: string }) {
  return (
    <div className="rounded-2xl border border-black/[0.06] dark:border-white/[0.06] bg-white dark:bg-[#131512] p-3.5 sm:p-4 shadow-soft">
      <p className="eyebrow">{label}</p>
      <p className={`mt-1 text-lg sm:text-2xl figure ${tone}`}>{formatCurrency(value)}</p>
      {hint && <p className="mt-0.5 text-[11px] sm:text-xs text-stone-500 dark:text-stone-400">{hint}</p>}
    </div>
  )
}

function IconButton({ title, d, onClick, danger = false }: { title: string; d: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      className={`p-1.5 rounded-md ${danger ? 'text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-900/40' : 'text-stone-500 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-neutral-700'}`}
    >
      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={d} /></svg>
    </button>
  )
}
