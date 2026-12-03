'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Button from '@/components/ui/Button'
import ConfirmModal from '@/components/ui/ConfirmModal'
import { DebtView, LinkInvite, leavePersonLink, respondLinkInvite } from '@/lib/actions/links'
import { WEEKDAY_NAMES } from '@/lib/weekly'
import { formatCurrency } from '@/lib/utils'

function dayLabel(key: string, withWeekday = false) {
  if (!key) return ''
  const [y, m, d] = key.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  const short = `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`
  return withWeekday ? `${WEEKDAY_NAMES[date.getDay()].slice(0, 3)}, ${short}` : short
}

/** Na conta de quem deve: convites para aceitar ou recusar e o que deve a quem ligou a conta. */
export default function MyDebts({ invites, debts }: { invites: LinkInvite[]; debts: DebtView[] }) {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [leaving, setLeaving] = useState<DebtView | null>(null)

  if (invites.length === 0 && debts.length === 0) return null

  const respond = async (id: string, accept: boolean) => {
    setBusy(id)
    setError(null)
    try {
      await respondLinkInvite({ id, accept })
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível responder')
    } finally {
      setBusy(null)
    }
  }

  const leave = async () => {
    if (!leaving) return
    setBusy(leaving.linkId)
    try {
      await leavePersonLink({ id: leaving.linkId })
      setLeaving(null)
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível desligar')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-4">
      {invites.map(invite => (
        <section key={invite.id} className="panel p-5 flex flex-col sm:flex-row sm:items-center gap-4" aria-label="Convite para ligar contas">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <span className="h-10 w-10 shrink-0 rounded-full bg-primary-400/20 text-primary-800 dark:text-primary-300 flex items-center justify-center font-bold">
              {invite.ownerName.charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0">
              <p className="font-display font-semibold text-ink dark:text-stone-50">{invite.ownerName} quer te mostrar quanto você deve</p>
              <p className="text-sm text-stone-500 dark:text-stone-400">
                Se aceitar, aparece aqui o que você deve, o que tem neste mês e o plano de pagamento. {invite.ownerName} não vê nada da sua conta.
              </p>
            </div>
          </div>
          <div className="flex gap-2 shrink-0">
            <Button variant="secondary" disabled={busy === invite.id} onClick={() => respond(invite.id, false)}>Recusar</Button>
            <Button loading={busy === invite.id} onClick={() => respond(invite.id, true)}>Aceitar</Button>
          </div>
        </section>
      ))}

      {debts.map(debt => {
        const weekly = debt.weekly
        const nextSlot = weekly?.slots.find(slot => slot.status === 'today' || slot.status === 'upcoming')
        const monthDone = Number(debt.remainingThisMonth) <= 0
        return (
          <section key={debt.linkId} className="panel overflow-hidden" aria-label={`O que você deve a ${debt.ownerName}`}>
            <div className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="eyebrow">Você deve a {debt.ownerName}</p>
                  <p className="mt-1 font-display text-3xl font-semibold tracking-[-0.02em] tabular-nums text-ink dark:text-stone-50">{formatCurrency(debt.totalOwed)}</p>
                  <p className="text-xs text-stone-500 dark:text-stone-400">no total, contando as próximas parcelas</p>
                </div>
                <button type="button" onClick={() => setLeaving(debt)} className="text-xs text-stone-400 hover:text-stone-700 dark:hover:text-stone-200">Desligar</button>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-3 rounded-xl bg-stone-50 dark:bg-white/[0.03] p-3">
                <div>
                  <p className="text-xs text-stone-500 dark:text-stone-400 first-letter:uppercase">{debt.monthLabel}</p>
                  <p className="font-semibold tabular-nums text-stone-900 dark:text-stone-100">{formatCurrency(debt.monthTotal)}</p>
                </div>
                <div>
                  <p className="text-xs text-stone-500 dark:text-stone-400">Já pago</p>
                  <p className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{formatCurrency(debt.paidThisMonth)}</p>
                </div>
                <div>
                  <p className="text-xs text-stone-500 dark:text-stone-400">Falta no mês</p>
                  <p className={`font-semibold tabular-nums ${monthDone ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                    {monthDone ? 'Em dia' : formatCurrency(debt.remainingThisMonth)}
                  </p>
                </div>
              </div>

              {!monthDone && (
                <p className="mt-3 text-sm text-stone-700 dark:text-stone-200">
                  {weekly && nextSlot && Number(weekly.perWeek) > 0 ? (
                    <>Pagar <strong className="tabular-nums">{formatCurrency(weekly.perWeek)}</strong> por semana, toda {WEEKDAY_NAMES[weekly.weekday]} · próxima {nextSlot.status === 'today' ? 'hoje' : dayLabel(nextSlot.date, true)}{weekly.missedWeeks > 0 && <span className="text-amber-600 dark:text-amber-400"> · {weekly.missedWeeks === 1 ? '1 semana ficou' : `${weekly.missedWeeks} semanas ficaram`} sem pagamento</span>}</>
                  ) : (
                    <>Pagar <strong className="tabular-nums">{formatCurrency(debt.remainingThisMonth)}</strong>{debt.deadline && <> até {dayLabel(debt.deadline)}</>}</>
                  )}
                </p>
              )}

              {debt.charges.length > 0 && (
                <details className="mt-3 group">
                  <summary className="cursor-pointer text-sm font-medium text-stone-600 dark:text-stone-300 hover:text-ink dark:hover:text-white">
                    O que tem neste mês ({debt.charges.length})
                  </summary>
                  <ul className="mt-2 divide-y divide-black/[0.05] dark:divide-white/[0.06] text-sm">
                    {debt.charges.map((charge, index) => (
                      <li key={index} className="flex justify-between gap-3 py-1.5">
                        <span className="min-w-0 truncate text-stone-700 dark:text-stone-200">
                          {charge.description} <span className="text-stone-400">· {charge.installmentLabel}{charge.carried && ` · de ${charge.originLabel}`}</span>
                        </span>
                        <span className="tabular-nums text-stone-900 dark:text-stone-100">{formatCurrency(charge.amount)}</span>
                      </li>
                    ))}
                  </ul>
                  {debt.payments.length > 0 && (
                    <p className="mt-2 text-xs text-stone-500 dark:text-stone-400">
                      Pagamentos registrados: {debt.payments.map(payment => `${formatCurrency(payment.amount)} em ${dayLabel(payment.paymentDate)}`).join(' · ')}
                    </p>
                  )}
                </details>
              )}
            </div>
          </section>
        )
      })}

      {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}

      <ConfirmModal
        isOpen={Boolean(leaving)}
        onClose={() => setLeaving(null)}
        onConfirm={leave}
        loading={Boolean(leaving && busy === leaving.linkId)}
        title="Desligar?"
        message={leaving ? `Você para de ver aqui o que deve a ${leaving.ownerName}. Nada muda na conta de ${leaving.ownerName}.` : ''}
        confirmText="Desligar"
      />
    </div>
  )
}
