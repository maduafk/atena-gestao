'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Card, { EmptyState } from '@/components/ui/Card'
import Button from '@/components/ui/Button'
import Modal from '@/components/ui/Modal'
import Input from '@/components/ui/Input'
import ConfirmModal from '@/components/ui/ConfirmModal'
import {
  SubscriptionData,
  SubscriptionInput,
  SubscriptionSuggestion,
  cancelSubscription,
  createSubscription,
  deleteSubscription,
  reactivateSubscription,
  updateSubscription,
} from '@/lib/actions/subscriptions'
import { SPENDING_CATEGORIES } from '@/lib/categories'
import { formatCurrency } from '@/lib/utils'

interface CardOption {
  id: string
  name: string
}

type FormState = (SubscriptionInput & { id?: string }) | null

function todayKey() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function dateLabel(key: string) {
  const [y, m, d] = key.split('-')
  return `${d}/${m}/${y}`
}

function monthLabel(key: string) {
  const [y, m] = key.split('-')
  return `${m}/${y}`
}

export default function SubscriptionsView({ subscriptions, suggestions, cards }: {
  subscriptions: SubscriptionData[]
  suggestions: SubscriptionSuggestion[]
  cards: CardOption[]
}) {
  const router = useRouter()
  const [form, setForm] = useState<FormState>(null)
  const [canceling, setCanceling] = useState<SubscriptionData | null>(null)
  const [cancelDate, setCancelDate] = useState(todayKey())
  const [deleting, setDeleting] = useState<SubscriptionData | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const active = subscriptions.filter(sub => !sub.canceledAt)
  const canceled = subscriptions.filter(sub => sub.canceledAt)
  const monthly = active.reduce((sum, sub) => sum + Number(sub.amount), 0)
  const savedMonthly = canceled.reduce((sum, sub) => sum + Number(sub.amount), 0)

  const byPayment = new Map<string, number>()
  for (const sub of active) {
    const label = sub.cardName ?? 'Débito em conta'
    byPayment.set(label, (byPayment.get(label) || 0) + Number(sub.amount))
  }

  const currentMonth = todayKey().slice(0, 7)
  const openNew = (preset?: Partial<SubscriptionInput>) => {
    setError(null)
    setForm({
      name: '',
      amount: '',
      category: 'Assinaturas',
      cardId: cards[0]?.id ?? null,
      billingDay: new Date().getDate(),
      startMonth: currentMonth,
      note: '',
      ...preset,
    })
  }

  const run = async (action: () => Promise<void>, after?: () => void) => {
    setSaving(true)
    setError(null)
    try {
      await action()
      after?.()
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar')
    } finally {
      setSaving(false)
    }
  }

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!form) return
    const payload: SubscriptionInput = {
      name: form.name,
      amount: String(form.amount),
      category: form.category,
      cardId: form.cardId || null,
      billingDay: Number(form.billingDay),
      startMonth: form.startMonth,
      note: form.note,
    }
    run(() => (form.id ? updateSubscription(form.id, payload) : createSubscription(payload)), () => setForm(null))
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Por mês" value={formatCurrency(monthly)} hint={`${active.length} ativa(s)`} />
        <Stat label="Por ano" value={formatCurrency(monthly * 12)} />
        <Stat label="Economia com cancelamentos" value={formatCurrency(savedMonthly)} hint="por mês" tone="text-emerald-600 dark:text-emerald-400" />
        <div className="rounded-2xl bg-white dark:bg-neutral-900 border border-stone-200/70 dark:border-neutral-800 p-4 shadow-soft">
          <p className="text-xs font-medium text-stone-500 dark:text-stone-400">Onde cai</p>
          {byPayment.size === 0 ? <p className="mt-1 text-sm text-stone-400">—</p> : (
            <ul className="mt-1 space-y-0.5 text-sm">
              {Array.from(byPayment.entries()).map(([label, value]) => (
                <li key={label} className="flex justify-between gap-2">
                  <span className="truncate text-stone-600 dark:text-stone-300">{label}</span>
                  <span className="tabular-nums font-medium text-stone-900 dark:text-stone-100">{formatCurrency(value)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {error && !form && !canceling && <div className="rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 p-3 text-sm text-rose-700 dark:text-rose-300">{error}</div>}

      <Card
        title="Assinaturas ativas"
        subtitle="Todo mês a cobrança entra sozinha na fatura do cartão escolhido (ou no débito)."
        action={<Button size="sm" onClick={() => openNew()}>Nova assinatura</Button>}
        padding={false}
      >
        {active.length === 0 ? (
          <div className="px-5 pb-5">
            <EmptyState title="Nenhuma assinatura" text="Cadastre Netflix, Spotify, academia, iCloud… e elas passam a ser lançadas todo mês." />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-clean">
              <thead>
                <tr>
                  <th>Assinatura</th>
                  <th>Onde cai</th>
                  <th>Dia</th>
                  <th className="!text-right">Por mês</th>
                  <th className="!text-right">Já pago</th>
                  <th><span className="sr-only">Ações</span></th>
                </tr>
              </thead>
              <tbody>
                {active.map(sub => (
                  <tr key={sub.id}>
                    <td className="min-w-[10rem]">
                      <p className="font-medium text-stone-800 dark:text-stone-100">{sub.name}</p>
                      <p className="text-xs text-stone-400">{sub.category} · desde {monthLabel(sub.startMonth)}{sub.note ? ` · ${sub.note}` : ''}</p>
                    </td>
                    <td className="whitespace-nowrap text-stone-600 dark:text-stone-300">
                      {sub.cardName ?? 'Débito em conta'}
                      {sub.cardName === 'Cartão removido' && <span className="block text-xs text-rose-600">Escolha outro cartão</span>}
                    </td>
                    <td className="tabular-nums text-stone-600 dark:text-stone-300">{sub.billingDay}</td>
                    <td className="text-right tabular-nums font-semibold whitespace-nowrap">{formatCurrency(sub.amount)}</td>
                    <td className="text-right tabular-nums text-stone-500 dark:text-stone-400 whitespace-nowrap">
                      {formatCurrency(sub.chargedTotal)}
                      <span className="block text-xs">{sub.chargedCount} cobrança(s)</span>
                    </td>
                    <td className="whitespace-nowrap text-right">
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" onClick={() => { setError(null); setForm({ ...sub, note: sub.note ?? '' }) }}>Editar</Button>
                        <Button size="sm" variant="secondary" onClick={() => { setError(null); setCancelDate(todayKey()); setCanceling(sub) }}>Cancelar</Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {suggestions.length > 0 && (
        <Card title="Parecem assinaturas" subtitle="Compras com a categoria Assinaturas nos últimos meses que ainda não estão cadastradas.">
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {suggestions.map(item => (
              <button
                key={item.name}
                type="button"
                onClick={() => openNew({ name: item.name, amount: item.amount, cardId: item.cardId, billingDay: item.billingDay })}
                className="text-left rounded-xl border border-dashed border-stone-300 dark:border-neutral-700 p-3 hover:border-primary-400 hover:bg-primary-50/40 dark:hover:bg-primary-950/20"
              >
                <p className="font-medium text-stone-800 dark:text-stone-100 truncate">{item.name}</p>
                <p className="text-xs text-stone-500 dark:text-stone-400">{formatCurrency(item.amount)} · {item.cardName ?? 'cartão'} · {item.months} mês(es)</p>
                <p className="mt-1 text-xs font-medium text-primary-600 dark:text-primary-400">+ Adicionar</p>
              </button>
            ))}
          </div>
        </Card>
      )}

      {canceled.length > 0 && (
        <Card title="Canceladas" padding={false}>
          <div className="overflow-x-auto">
            <table className="table-clean">
              <thead>
                <tr>
                  <th>Assinatura</th>
                  <th>Cancelada em</th>
                  <th className="!text-right">Era por mês</th>
                  <th className="!text-right">Pagou no total</th>
                  <th><span className="sr-only">Ações</span></th>
                </tr>
              </thead>
              <tbody>
                {canceled.map(sub => (
                  <tr key={sub.id} className="text-stone-500 dark:text-stone-400">
                    <td className="font-medium">{sub.name}<span className="block text-xs font-normal">{sub.cardName ?? 'Débito em conta'}</span></td>
                    <td className="tabular-nums">{sub.canceledAt && dateLabel(sub.canceledAt)}</td>
                    <td className="text-right tabular-nums">{formatCurrency(sub.amount)}</td>
                    <td className="text-right tabular-nums">{formatCurrency(sub.chargedTotal)}</td>
                    <td className="text-right whitespace-nowrap">
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="ghost" loading={saving} onClick={() => run(() => reactivateSubscription(sub.id))}>Reativar</Button>
                        <Button size="sm" variant="ghost" onClick={() => setDeleting(sub)}>Apagar</Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        isOpen={!!form}
        onClose={() => setForm(null)}
        title={form?.id ? 'Editar assinatura' : 'Nova assinatura'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setForm(null)}>Voltar</Button>
            <Button type="submit" form="subscription-form" loading={saving}>Salvar</Button>
          </>
        }
      >
        {form && (
          <form id="subscription-form" onSubmit={submit} className="space-y-4">
            <Input id="sub-name" label="Nome" placeholder="Ex.: Netflix" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            <div className="grid grid-cols-2 gap-3">
              <Input id="sub-amount" label="Valor por mês" type="number" step="0.01" min="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} required />
              <Input id="sub-day" label="Dia da cobrança" type="number" min="1" max="31" value={form.billingDay} onChange={(e) => setForm({ ...form, billingDay: Number(e.target.value) })} required />
            </div>
            <label className="block text-sm font-medium text-stone-700 dark:text-stone-300">
              Onde cai
              <select className="field mt-1.5" value={form.cardId ?? ''} onChange={(e) => setForm({ ...form, cardId: e.target.value || null })}>
                {cards.map(card => <option key={card.id} value={card.id}>Cartão {card.name}</option>)}
                <option value="">Débito em conta</option>
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm font-medium text-stone-700 dark:text-stone-300">
                Categoria
                <select className="field mt-1.5" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                  {SPENDING_CATEGORIES.map(category => <option key={category} value={category}>{category}</option>)}
                </select>
              </label>
              <Input id="sub-start" label="Lançar desde" type="month" value={form.startMonth} onChange={(e) => setForm({ ...form, startMonth: e.target.value })} required />
            </div>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              Os meses desde o início até agora são lançados de uma vez. Se você já tinha lançado à mão uma cobrança com o mesmo nome e valor, ela é aproveitada e não duplica.
              {form.id && ' Mudar o valor vale para as próximas cobranças.'}
            </p>
            <Input id="sub-note" label="Observação" placeholder="Opcional (ex.: plano família)" value={form.note ?? ''} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
          </form>
        )}
      </Modal>

      <Modal
        isOpen={!!canceling}
        onClose={() => setCanceling(null)}
        title={`Cancelar ${canceling?.name ?? ''}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCanceling(null)}>Voltar</Button>
            <Button
              loading={saving}
              onClick={() => canceling && run(() => cancelSubscription(canceling.id, cancelDate), () => setCanceling(null))}
            >
              Registrar cancelamento
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input id="cancel-date" label="Cancelada em" type="date" value={cancelDate} onChange={(e) => setCancelDate(e.target.value)} required />
          <p className="text-sm text-stone-600 dark:text-stone-300">
            Para de lançar a partir dessa data. Se já existe cobrança depois dela que ainda não foi paga, ela sai da fatura.
            Você economiza {canceling && formatCurrency(canceling.amount)} por mês.
          </p>
          {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
        </div>
      </Modal>

      <ConfirmModal
        isOpen={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && run(() => deleteSubscription(deleting.id), () => setDeleting(null))}
        title="Apagar assinatura"
        message="Some da lista. As cobranças que já foram lançadas continuam nas faturas."
        confirmText="Apagar"
        loading={saving}
      />
    </div>
  )
}

function Stat({ label, value, hint, tone = 'text-stone-900 dark:text-stone-50' }: { label: string; value: string; hint?: string; tone?: string }) {
  return (
    <div className="rounded-2xl bg-white dark:bg-neutral-900 border border-stone-200/70 dark:border-neutral-800 p-4 shadow-soft">
      <p className="text-xs font-medium text-stone-500 dark:text-stone-400">{label}</p>
      <p className={`mt-1 text-lg sm:text-xl font-semibold tabular-nums ${tone}`}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">{hint}</p>}
    </div>
  )
}
