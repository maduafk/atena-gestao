'use client'

import { useEffect, useState } from 'react'
import Modal from '@/components/ui/Modal'
import Button from '@/components/ui/Button'
import Input from '@/components/ui/Input'
import { getLoanDetail, LoanData, LoanDetail, LoanInstallmentState, updateLoan } from '@/lib/actions/loans'
import { formatCurrency } from '@/lib/utils'

const STATE: Record<LoanInstallmentState, { label: string; tone: string }> = {
  paid: { label: 'Pago', tone: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' },
  unpaid: { label: 'Não pagou', tone: 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300' },
  current: { label: 'Fatura atual', tone: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' },
  future: { label: 'Próxima', tone: 'bg-stone-100 text-stone-600 dark:bg-neutral-800 dark:text-stone-300' },
}

function dateKey(date: Date) {
  return new Date(date).toISOString().slice(0, 10)
}

function dayLabel(date: Date) {
  const [y, m, d] = dateKey(date).split('-')
  return `${d}/${m}/${y}`
}

interface LoanDetailModalProps {
  loanId: string | null
  onClose: () => void
  onChanged: () => void
  onPay: (loan: LoanData) => void
  onDelete: (loan: LoanData) => void
}

/** Abre um empréstimo: resumo, parcelas mês a mês e edição. */
export default function LoanDetailModal({ loanId, onClose, onChanged, onPay, onDelete }: LoanDetailModalProps) {
  const [loan, setLoan] = useState<LoanDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = async (id: string) => {
    setLoading(true)
    setError(null)
    try {
      setLoan(await getLoanDetail(id))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível abrir')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    setEditing(false)
    setLoan(null)
    if (loanId) load(loanId)
  }, [loanId])

  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!loan) return
    const form = new FormData(e.currentTarget)
    setSaving(true)
    setError(null)
    try {
      await updateLoan({
        loanId: loan.id,
        borrowerName: String(form.get('borrowerName') || ''),
        description: String(form.get('description') || ''),
        amount: String(form.get('amount') || ''),
        loanDate: String(form.get('loanDate') || ''),
        installments: Number(form.get('installments') || 1),
      })
      setEditing(false)
      await load(loan.id)
      onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar')
    } finally {
      setSaving(false)
    }
  }

  const total = loan ? Number(loan.amount) : 0
  const progress = loan && total > 0 ? Math.min(Number(loan.paidAmount) / total, 1) : 0

  return (
    <Modal
      isOpen={Boolean(loanId)}
      onClose={onClose}
      size="lg"
      title={loan ? `${loan.borrowerName} · ${loan.description}` : 'Empréstimo'}
      footer={
        // Cada botão com sua chave: sem isso, o "Editar" vira o "Salvar" no mesmo clique e já envia o formulário.
        loan && (editing ? (
          <>
            <Button key="cancel" variant="secondary" onClick={() => { setEditing(false); setError(null) }}>Cancelar</Button>
            <Button key="save" type="submit" form="loan-edit-form" loading={saving}>Salvar</Button>
          </>
        ) : (
          <>
            <Button key="delete" variant="ghost" className="mr-auto !text-rose-600 dark:!text-rose-400" onClick={() => onDelete(loan)}>Apagar</Button>
            <Button key="edit" variant="secondary" onClick={() => { setError(null); setEditing(true) }}>Editar</Button>
            {loan.status !== 'paid' && <Button key="pay" onClick={() => onPay(loan)}>Recebi</Button>}
          </>
        ))
      }
    >
      {loading && !loan ? (
        <div className="space-y-3 pb-2">
          <div className="h-16 rounded-xl bg-stone-100 dark:bg-neutral-800 animate-pulse" />
          <div className="h-32 rounded-xl bg-stone-100 dark:bg-neutral-800 animate-pulse" />
        </div>
      ) : !loan ? (
        <p className="pb-3 text-sm text-rose-600 dark:text-rose-400">{error || 'Empréstimo não encontrado'}</p>
      ) : editing ? (
        <form id="loan-edit-form" key={loan.id} onSubmit={save} className="space-y-4 pb-1">
          <Input id="loan-edit-person" name="borrowerName" label="Pessoa" defaultValue={loan.borrowerName} required />
          <Input id="loan-edit-description" name="description" label="O que foi comprado" defaultValue={loan.description} required />
          <div className="grid grid-cols-2 gap-3">
            <Input id="loan-edit-amount" name="amount" type="number" step="0.01" min="0.01" label="Valor total" defaultValue={loan.amount} required />
            <Input id="loan-edit-date" name="loanDate" type="date" label="Data" defaultValue={dateKey(loan.loanDate)} required />
          </div>
          <div>
            <label htmlFor="loan-edit-installments" className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1.5">Parcelas</label>
            <select id="loan-edit-installments" name="installments" defaultValue={Math.max(loan.installments, 1)} className="field">
              {Array.from({ length: 48 }, (_, i) => (
                <option key={i + 1} value={i + 1}>{i + 1}x {i === 0 ? '(à vista)' : ''}</option>
              ))}
            </select>
          </div>
          <p className="rounded-xl bg-stone-50 dark:bg-neutral-800/60 p-3 text-xs text-stone-600 dark:text-stone-300">
            Mudar valor, data ou parcelas refaz as parcelas na fatura do {loan.cardName}. O que já estava pago ou marcado como “não pagou” no mesmo mês continua assim.
          </p>
          {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
        </form>
      ) : (
        <div className="space-y-4 pb-1">
          <p className="text-sm text-stone-500 dark:text-stone-400">
            {dayLabel(loan.loanDate)} · cartão {loan.cardName}
            {loan.installments > 1 ? ` · ${loan.installments}x de ${formatCurrency(total / loan.installments)}` : ' · à vista'}
          </p>

          <div className="grid grid-cols-3 gap-3 rounded-xl bg-stone-50 dark:bg-white/[0.03] p-3">
            <div>
              <p className="text-xs text-stone-500 dark:text-stone-400">Total</p>
              <p className="font-semibold tabular-nums text-stone-900 dark:text-stone-100">{formatCurrency(loan.amount)}</p>
            </div>
            <div>
              <p className="text-xs text-stone-500 dark:text-stone-400">Já pagou</p>
              <p className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{formatCurrency(loan.paidAmount)}</p>
            </div>
            <div>
              <p className="text-xs text-stone-500 dark:text-stone-400">Falta</p>
              <p className={`font-semibold tabular-nums ${loan.status === 'paid' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                {loan.status === 'paid' ? 'Quitado' : formatCurrency(loan.remainingAmount)}
              </p>
            </div>
          </div>
          <div className="h-2 rounded-full bg-stone-100 dark:bg-neutral-800 overflow-hidden" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${progress * 100}%` }} />
          </div>

          {loan.schedule.length > 0 ? (
            <div>
              <p className="text-xs font-medium text-stone-500 dark:text-stone-400 mb-1.5">Parcelas na fatura</p>
              <ul className="divide-y divide-stone-100 dark:divide-neutral-800 rounded-xl border border-stone-100 dark:border-neutral-800">
                {loan.schedule.map(item => (
                  <li key={item.number} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span className="text-stone-700 dark:text-stone-200">
                      <span className="tabular-nums text-stone-400">{item.number}/{loan.schedule.length}</span>{' '}
                      <span className="first-letter:uppercase inline-block">{item.label}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="tabular-nums font-medium text-stone-900 dark:text-stone-100">{formatCurrency(item.amount)}</span>
                      <span className={`chip ${STATE[item.state].tone}`}>{STATE[item.state].label}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-stone-500 dark:text-stone-400">
                Parcelas de faturas que já passaram contam como pagas. Se não pagou, marque “não pagou” em Cobranças.
              </p>
            </div>
          ) : (
            <p className="text-xs text-stone-500 dark:text-stone-400">Este empréstimo não tem parcelas na fatura (lançado antes das parcelas existirem).</p>
          )}
          {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
        </div>
      )}
    </Modal>
  )
}
