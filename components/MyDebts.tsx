'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Button from '@/components/ui/Button'
import ConfirmModal from '@/components/ui/ConfirmModal'
import { DebtView, LinkInvite, leavePersonLink, respondLinkInvite } from '@/lib/actions/links'
import type { DebtItem } from '@/lib/people-data'
import { WEEKDAY_NAMES, weekdaysBetween } from '@/lib/weekly'
import { formatCurrency } from '@/lib/utils'

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

function dayLabel(key: string, withWeekday = false) {
  if (!key) return ''
  const [y, m, d] = key.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  const short = `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`
  return withWeekday ? `${WEEKDAY_NAMES[date.getDay()].slice(0, 3)}, ${short}` : short
}

function monthShort(month: string) {
  const [y, m] = month.split('-').map(Number)
  return `${MONTHS[m - 1]}/${String(y).slice(2)}`
}

/** Quantas vezes o dia da semana cai na fatura desse mês (do fechamento anterior até o fechamento). */
function weeksInMonth(month: string, closingDay: number, weekday: number) {
  const [y, m] = month.split('-').map(Number)
  const clamp = (year: number, monthIndex: number) => new Date(year, monthIndex, Math.min(closingDay, new Date(year, monthIndex + 1, 0).getDate()))
  return weekdaysBetween(clamp(y, m - 2), clamp(y, m - 1), weekday).length || 1
}

const STATE = {
  paid: { label: 'pago', tone: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' },
  unpaid: { label: 'não pago', tone: 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300' },
  current: { label: 'este mês', tone: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' },
  future: { label: 'vem', tone: 'bg-white text-stone-600 border border-stone-200 dark:bg-neutral-900 dark:text-stone-300 dark:border-neutral-700' },
} as const

/** Na conta de quem deve: convites para aceitar ou recusar e tudo o que deve a quem ligou a conta. */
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
                Se aceitar, aparece em Cobranças tudo o que você deve, o que já pagou e quanto pagar em cada semana ou mês. {invite.ownerName} não vê nada da sua conta.
              </p>
            </div>
          </div>
          <div className="flex gap-2 shrink-0">
            <Button variant="secondary" disabled={busy === invite.id} onClick={() => respond(invite.id, false)}>Recusar</Button>
            <Button loading={busy === invite.id} onClick={() => respond(invite.id, true)}>Aceitar</Button>
          </div>
        </section>
      ))}

      {debts.map(debt => <DebtCard key={debt.linkId} debt={debt} onLeave={() => setLeaving(debt)} />)}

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

function DebtCard({ debt, onLeave }: { debt: DebtView; onLeave: () => void }) {
  const [showPaid, setShowPaid] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const weekly = debt.weekly
  const total = Number(debt.monthTotal)
  const paid = Number(debt.paidThisMonth)
  const progress = total > 0 ? Math.min(paid / total, 1) : 0
  const settled = total > 0 && paid >= total
  const nextSlot = weekly?.slots.find(slot => (slot.status === 'today' || slot.status === 'upcoming') && Number(slot.suggested) > 0)
  const closingDay = Number(debt.deadline.split('-')[2]) || 1
  // O que foi pago no mês atual (em Cobranças) ainda não está nas parcelas: entra quando a fatura fecha.
  const paidMonth = debt.isCurrentMonth ? Math.min(paid, total) : 0
  const totalPaid = Number(debt.totalPaid) + paidMonth
  const totalLeft = Math.max(Number(debt.totalOwed) - paidMonth, 0)
  const open = debt.items.filter(item => Number(item.remaining) > 0)
  const done = debt.items.filter(item => Number(item.remaining) <= 0)

  return (
    <section className="panel overflow-hidden" aria-label={`O que você deve a ${debt.ownerName}`}>
      <div className="p-5">
        {/* Quem e quanto no total */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 shrink-0 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-700 dark:text-primary-300 flex items-center justify-center font-semibold">
              {debt.ownerName.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-stone-900 dark:text-stone-100 truncate">Você deve a {debt.ownerName}</p>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                {weekly ? `Paga por semana · toda ${WEEKDAY_NAMES[weekly.weekday]}` : 'Paga por mês'} · {open.length} compra(s) em aberto · mude o mês lá em cima
              </p>
            </div>
          </div>
          <button type="button" onClick={onLeave} className="text-xs text-stone-400 hover:text-stone-700 dark:hover:text-stone-200">Desligar</button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-stone-50 dark:bg-white/[0.03] p-3">
          <div>
            <p className="text-xs text-stone-500 dark:text-stone-400">Falta pagar no total</p>
            <p className="font-display text-2xl font-semibold tabular-nums text-ink dark:text-stone-50">{formatCurrency(totalLeft)}</p>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">contando as próximas parcelas</p>
          </div>
          <div>
            <p className="text-xs text-stone-500 dark:text-stone-400">Já pago</p>
            <p className="font-display text-2xl font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{formatCurrency(totalPaid)}</p>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">de tudo o que já comprou</p>
          </div>
        </div>

        {/* Valores do mês, como em Cobranças */}
        <p className="mt-4 text-xs font-medium uppercase tracking-wide text-stone-500 dark:text-stone-400 first-letter:uppercase">{debt.monthLabel}</p>
        <div className="mt-1 grid grid-cols-3 gap-3">
          <div>
            <p className="text-xs text-stone-500 dark:text-stone-400">Do mês</p>
            <p className="font-semibold tabular-nums text-stone-900 dark:text-stone-100">{formatCurrency(debt.monthTotal)}</p>
          </div>
          <div>
            <p className="text-xs text-stone-500 dark:text-stone-400">Pago</p>
            <p className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{formatCurrency(debt.paidThisMonth)}</p>
          </div>
          <div>
            <p className="text-xs text-stone-500 dark:text-stone-400">Falta</p>
            <p className={`font-semibold tabular-nums ${settled || total === 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
              {settled ? 'Em dia' : formatCurrency(debt.remainingThisMonth)}
            </p>
          </div>
        </div>
        {total > 0 && (
          <div className="mt-3 h-2 rounded-full bg-stone-100 dark:bg-neutral-800 overflow-hidden" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${progress * 100}%` }} />
          </div>
        )}

        {/* Plano semanal */}
        {weekly && total > 0 && (
          <div className="mt-4 rounded-xl border border-primary-200 dark:border-primary-900/60 bg-primary-50/70 dark:bg-primary-950/30 p-4">
            {Number(weekly.remaining) <= 0 ? (
              <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">Tudo pago até o fechamento de {dayLabel(weekly.deadline)}.</p>
            ) : weekly.remainingSlots === 0 ? (
              <p className="text-sm text-stone-700 dark:text-stone-200">
                O fechamento ({dayLabel(weekly.deadline)}) já passou e ainda faltam <strong className="tabular-nums">{formatCurrency(weekly.remaining)}</strong> deste mês.
              </p>
            ) : (
              <>
                <p className="text-xs font-medium uppercase tracking-wide text-primary-700 dark:text-primary-300">
                  {debt.isCurrentMonth
                    ? <>Pagar {nextSlot?.status === 'today' ? 'hoje' : `na próxima ${WEEKDAY_NAMES[weekly.weekday]}`}{nextSlot && ` (${dayLabel(nextSlot.date)})`}</>
                    : <>Fatura de {debt.monthLabel.split(' ')[0]}{nextSlot && `: começa ${WEEKDAY_NAMES[weekly.weekday]}, ${dayLabel(nextSlot.date)}`}</>}
                </p>
                <div className="mt-1 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
                  <p className="text-3xl font-semibold tabular-nums text-stone-900 dark:text-stone-50">
                    {formatCurrency(weekly.perWeek)}
                    <span className="ml-1 text-sm font-normal text-stone-500 dark:text-stone-400">por semana</span>
                  </p>
                  <div className="text-right">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-stone-500 dark:text-stone-400">Até {dayLabel(weekly.deadline)}</p>
                    <p className="font-semibold tabular-nums text-stone-900 dark:text-stone-100">{formatCurrency(weekly.remaining)}</p>
                  </div>
                </div>
                <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">
                  {weekly.remainingSlots === 1 ? 'Última' : `${weekly.remainingSlots}`} {weekly.remainingSlots === 1 ? WEEKDAY_NAMES[weekly.weekday] : `${WEEKDAY_NAMES[weekly.weekday]}s`} até o fechamento em {dayLabel(weekly.deadline)} · do mês {formatCurrency(weekly.total)}, já pago {formatCurrency(weekly.paid)}.
                </p>
                {weekly.missedWeeks > 0 && (
                  <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                    {weekly.missedWeeks === 1 ? '1 semana passou' : `${weekly.missedWeeks} semanas passaram`} sem pagamento ({formatCurrency(weekly.behind)} no total). Esse valor já está somado nas próximas semanas.
                  </p>
                )}
              </>
            )}
            {weekly.slots.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {weekly.slots.map(slot => {
                  const paidSlot = slot.status === 'paid'
                  return (
                    <span
                      key={slot.date}
                      className={`chip ${
                        paidSlot
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                          : slot.status === 'past'
                            ? 'bg-stone-200/70 text-stone-500 dark:bg-neutral-800 dark:text-stone-400'
                            : slot.status === 'today'
                              ? 'bg-primary-600 text-white'
                              : 'bg-white text-stone-700 dark:bg-neutral-900 dark:text-stone-200 border border-stone-200 dark:border-neutral-700'
                      }`}
                    >
                      {dayLabel(slot.date)}
                      {paidSlot
                        ? <span className="tabular-nums">· {formatCurrency(slot.paid ?? '0')} ✓</span>
                        : slot.status === 'past'
                          ? <span>· sem pagamento</span>
                          : Number(slot.suggested) > 0 && <span className="tabular-nums opacity-80">· {formatCurrency(slot.suggested)}</span>}
                    </span>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {!weekly && total > 0 && !settled && (
          <p className="mt-3 text-sm text-stone-700 dark:text-stone-200">
            Pagar <strong className="tabular-nums">{formatCurrency(debt.remainingThisMonth)}</strong>{debt.deadline && <> até {dayLabel(debt.deadline)}</>}.
          </p>
        )}

        <button
          type="button"
          onClick={() => setExpanded(value => !value)}
          aria-expanded={expanded}
          className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-xl border border-stone-200 dark:border-neutral-800 py-2 text-sm font-medium text-stone-600 dark:text-stone-300 hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
        >
          {expanded ? 'Ver menos' : `Ver mais: pagamentos, próximos meses e as ${debt.items.length} compra(s)`}
          <svg className={`h-4 w-4 transition-transform ${expanded ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
        </button>

        {expanded && <>
        {/* Pagamentos do mês */}
        {debt.payments.length > 0 && (
          <div className="mt-4">
            <p className="text-xs font-medium text-stone-500 dark:text-stone-400 mb-1.5">Pago em {debt.monthLabel.split(' ')[0]}</p>
            <div className="divide-y divide-stone-100 dark:divide-neutral-800 rounded-xl border border-stone-100 dark:border-neutral-800">
              {debt.payments.map((payment, index) => (
                <div key={index} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span className="text-stone-600 dark:text-stone-300">{dayLabel(payment.paymentDate, true)}</span>
                  <span className="font-medium tabular-nums text-emerald-600 dark:text-emerald-400">{formatCurrency(payment.amount)}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Próximos meses */}
        {debt.upcoming.length > 0 && (
          <div className="mt-4">
            <p className="text-xs font-medium text-stone-500 dark:text-stone-400 mb-1.5">Próximos meses</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {debt.upcoming.map(item => (
                <div key={item.month} className="rounded-xl border border-stone-100 dark:border-neutral-800 px-3 py-2">
                  <p className="text-xs text-stone-500 dark:text-stone-400">{monthShort(item.month)}</p>
                  <p className="font-semibold tabular-nums text-stone-900 dark:text-stone-100">{formatCurrency(item.amount)}</p>
                  {weekly && (
                    <p className="text-[11px] tabular-nums text-stone-500 dark:text-stone-400">
                      ≈ {formatCurrency(Number(item.amount) / weeksInMonth(item.month, closingDay, weekly.weekday))} por semana
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Tudo o que deve, compra por compra */}
        {open.length > 0 && (
          <div className="mt-4">
            <p className="text-xs font-medium text-stone-500 dark:text-stone-400 mb-1.5">Compras em aberto</p>
            {paidMonth > 0 && (
              <p className="-mt-1 mb-2 text-[11px] text-stone-500 dark:text-stone-400">
                O que você pagou neste mês ({formatCurrency(paidMonth)}) vai para as parcelas de {debt.monthLabel.split(' ')[0]} quando a fatura fechar.
              </p>
            )}
            <ul className="space-y-2">
              {open.map((item, index) => <DebtItemRow key={`open-${index}`} item={item} />)}
            </ul>
          </div>
        )}

        {done.length > 0 && (
          <div className="mt-3">
            <button type="button" onClick={() => setShowPaid(value => !value)} className="text-sm font-medium text-stone-600 dark:text-stone-300 hover:text-ink dark:hover:text-white" aria-expanded={showPaid}>
              {showPaid ? 'Esconder' : 'Ver'} as já pagas ({done.length})
            </button>
            {showPaid && (
              <ul className="mt-2 space-y-2">
                {done.map((item, index) => <DebtItemRow key={`done-${index}`} item={item} />)}
              </ul>
            )}
          </div>
        )}
        </>}
      </div>
    </section>
  )
}

function DebtItemRow({ item }: { item: DebtItem }) {
  const total = Number(item.total)
  const progress = total > 0 ? Math.min(Number(item.paid) / total, 1) : 0
  const quitado = Number(item.remaining) <= 0
  return (
    <li className="rounded-xl border border-stone-100 dark:border-neutral-800 p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-stone-900 dark:text-stone-100 truncate">{item.description}</p>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            {item.kind === 'loan' ? 'Compra de' : 'Vence'} {dayLabel(item.date)}/{item.date.slice(2, 4)} · {formatCurrency(item.total)}
            {item.installments.length > 1 && ` em ${item.installments.length}x`}
          </p>
        </div>
        <div className="text-right shrink-0">
          {quitado ? (
            <span className="chip bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">Pago</span>
          ) : (
            <>
              <p className="text-sm font-semibold tabular-nums text-amber-600 dark:text-amber-400">falta {formatCurrency(item.remaining)}</p>
              {Number(item.paid) > 0 && <p className="text-[11px] tabular-nums text-stone-500 dark:text-stone-400">pago {formatCurrency(item.paid)}</p>}
            </>
          )}
        </div>
      </div>
      {!quitado && total > 0 && (
        <div className="mt-2 h-1.5 rounded-full bg-stone-100 dark:bg-neutral-800 overflow-hidden">
          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${progress * 100}%` }} />
        </div>
      )}
      {item.installments.length > 1 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {item.installments.map(part => (
            <span key={part.number} className={`chip !text-[11px] ${STATE[part.state].tone}`} title={STATE[part.state].label}>
              {monthShort(part.month)} · {formatCurrency(part.amount)}{part.state === 'paid' ? ' ✓' : ''}
            </span>
          ))}
        </div>
      )}
    </li>
  )
}
