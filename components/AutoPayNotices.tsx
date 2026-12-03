'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Button from '@/components/ui/Button'
import Modal from '@/components/ui/Modal'
import { AutoPayNotice, resolveAutoPayment } from '@/lib/actions/autopay'
import { formatCurrency, formatMonthDisplay, parseStatementMonth } from '@/lib/utils'

function daysLeft(expiresAt: string) {
  return Math.max(Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 86_400_000), 0)
}

/** Faturas vencidas que o app marcou como pagas: confirmar ou dizer o que não foi pago. */
export default function AutoPayNotices({ notices }: { notices: AutoPayNotice[] }) {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const [editing, setEditing] = useState<AutoPayNotice | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (notices.length === 0) return null

  const confirmAll = async (notice: AutoPayNotice) => {
    setBusy(notice.paymentId)
    setError(null)
    try {
      await resolveAutoPayment({ paymentId: notice.paymentId, mode: 'all' })
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar')
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="panel overflow-hidden" aria-label="Faturas marcadas como pagas">
      <div className="h-1 bg-amber-400" />
      <div className="p-5">
        <p className="eyebrow">Faturas vencidas</p>
        <p className="mt-0.5 font-display text-lg font-semibold tracking-[-0.01em] text-ink dark:text-stone-50">
          {notices.length === 1 ? 'Marquei 1 fatura como paga' : `Marquei ${notices.length} faturas como pagas`}
        </p>
        <p className="text-sm text-stone-500 dark:text-stone-400">
          Venceram e estavam em aberto, então não contam mais no limite do cartão. Se alguma não foi paga, me conta aqui.
        </p>

        <ul className="mt-4 space-y-2">
          {notices.map(notice => {
            const left = daysLeft(notice.expiresAt)
            const loans = notice.items.filter(item => item.personName).length
            return (
              <li key={notice.paymentId} className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border border-black/[0.07] dark:border-white/[0.07] bg-stone-50/80 dark:bg-white/[0.02] p-3">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span className="h-5 w-7 shrink-0 rounded-md ring-1 ring-inset ring-black/10 dark:ring-white/15" style={{ backgroundColor: notice.cardColor }} />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-stone-900 dark:text-stone-100 truncate">
                      {notice.cardName} · <span className="first-letter:uppercase inline-block">{formatMonthDisplay(parseStatementMonth(notice.statementMonth))}</span>
                    </p>
                    <p className="text-xs text-stone-500 dark:text-stone-400">
                      <span className="tabular-nums font-medium text-stone-700 dark:text-stone-200">{formatCurrency(notice.amount)}</span>
                      {' · '}{notice.items.length} {notice.items.length === 1 ? 'item' : 'itens'}
                      {loans > 0 && ` (${loans} de empréstimo)`}
                      {' · '}{left <= 1 ? 'aviso some amanhã' : `aviso some em ${left} dias`}
                    </p>
                  </div>
                </div>
                <div className="flex gap-2 shrink-0">
                  <Button size="sm" loading={busy === notice.paymentId} onClick={() => confirmAll(notice)}>Paguei tudo</Button>
                  <Button size="sm" variant="secondary" disabled={busy === notice.paymentId} onClick={() => { setError(null); setEditing(notice) }}>Não foi bem assim</Button>
                </div>
              </li>
            )
          })}
        </ul>
        {error && <p className="mt-3 text-sm text-rose-600 dark:text-rose-400">{error}</p>}
      </div>

      {editing && <FixModal notice={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); router.refresh() }} />}
    </section>
  )
}

function FixModal({ notice, onClose, onDone }: { notice: AutoPayNotice; onClose: () => void; onDone: () => void }) {
  const [mode, setMode] = useState<'items' | 'amount'>(notice.items.length > 1 ? 'items' : 'amount')
  const [unpaid, setUnpaid] = useState<Set<string>>(new Set())
  const [amount, setAmount] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const total = Number(notice.amount)
  const unpaidTotal = notice.items.filter(item => unpaid.has(item.installmentId)).reduce((sum, item) => sum + Number(item.amount), 0)
  const paidByAmount = Number(String(amount).replace(/\./g, '').replace(',', '.')) || 0
  const stillOpen = mode === 'items' ? unpaidTotal : Math.max(total - paidByAmount, 0)

  const toggle = (id: string) => setUnpaid(current => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })

  const save = async (override?: { mode: 'amount'; amount: string }) => {
    setSaving(true)
    setError(null)
    try {
      if (override) await resolveAutoPayment({ paymentId: notice.paymentId, ...override })
      else if (mode === 'items') await resolveAutoPayment({ paymentId: notice.paymentId, mode: 'items', unpaidInstallmentIds: Array.from(unpaid) })
      else await resolveAutoPayment({ paymentId: notice.paymentId, mode: 'amount', amount })
      onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar')
    } finally {
      setSaving(false)
    }
  }

  const canSave = mode === 'items' ? unpaid.size > 0 : amount.trim() !== '' && paidByAmount <= total

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`${notice.cardName} · ${formatMonthDisplay(parseStatementMonth(notice.statementMonth))}`}
      size="lg"
      footer={
        <>
          <Button variant="ghost" className="mr-auto" disabled={saving} onClick={() => save({ mode: 'amount', amount: '0' })}>Não paguei nada</Button>
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button loading={saving} disabled={!canSave} onClick={() => save()}>Salvar</Button>
        </>
      }
    >
      <p className="text-sm text-stone-600 dark:text-stone-300">
        A fatura de <strong className="tabular-nums">{formatCurrency(notice.amount)}</strong> foi marcada como paga. O que não foi pago volta a ficar em aberto e essa fatura não é mais marcada sozinha.
      </p>

      <div className="segmented mt-4" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'items'} onClick={() => setMode('items')}>Não paguei alguns itens</button>
        <button type="button" role="tab" aria-selected={mode === 'amount'} onClick={() => setMode('amount')}>Paguei só um valor</button>
      </div>

      {mode === 'items' ? (
        <ul className="mt-4 max-h-[45vh] overflow-y-auto divide-y divide-black/[0.05] dark:divide-white/[0.06] rounded-xl border border-black/[0.07] dark:border-white/[0.07]">
          {notice.items.map(item => (
            <li key={item.installmentId}>
              <label className="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-stone-50 dark:hover:bg-white/[0.03]">
                <input
                  type="checkbox"
                  checked={unpaid.has(item.installmentId)}
                  onChange={() => toggle(item.installmentId)}
                  className="h-4 w-4 rounded accent-rose-500"
                  aria-label={`Não paguei ${item.description}`}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium text-stone-900 dark:text-stone-100">{item.description}</span>
                    {item.personName && <span className="chip shrink-0 bg-primary-400/20 text-primary-800 dark:text-primary-300">Empréstimo · {item.personName}</span>}
                  </span>
                  <span className="block text-xs text-stone-500 dark:text-stone-400">{item.category} · parcela {item.installmentLabel}</span>
                </span>
                <span className="text-sm tabular-nums font-medium text-stone-900 dark:text-stone-100">{formatCurrency(item.amount)}</span>
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-4">
          <label htmlFor="autopay-amount" className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1.5">Quanto você pagou dessa fatura?</label>
          <input
            id="autopay-amount"
            inputMode="decimal"
            placeholder="0,00"
            value={amount}
            onChange={e => setAmount(e.target.value.replace(/[^\d.,]/g, ''))}
            className="field tabular-nums"
          />
          {paidByAmount > total && <p className="mt-1.5 text-sm text-rose-600 dark:text-rose-400">Maior que a fatura ({formatCurrency(notice.amount)}).</p>}
        </div>
      )}

      <div className="mt-4 flex items-center justify-between rounded-xl bg-stone-50 dark:bg-white/[0.03] px-4 py-3 text-sm">
        <span className="text-stone-600 dark:text-stone-300">Volta a ficar em aberto</span>
        <span className="font-semibold tabular-nums text-amber-600 dark:text-amber-400">{formatCurrency(stillOpen)}</span>
      </div>
      {error && <p className="mt-3 text-sm text-rose-600 dark:text-rose-400">{error}</p>}
    </Modal>
  )
}
