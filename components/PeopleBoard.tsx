'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Card, { EmptyState } from '@/components/ui/Card'
import Button from '@/components/ui/Button'
import Modal from '@/components/ui/Modal'
import Input from '@/components/ui/Input'
import ConfirmModal from '@/components/ui/ConfirmModal'
import PersonCharges from '@/components/PersonCharges'
import ExportLoansButton from '@/components/ExportLoansButton'
import { PersonOverview, addPastWeekPayments, addPersonPayment, archivePerson, deletePersonPayment, restorePerson, savePersonPlan } from '@/lib/actions/people'
import { WEEKDAY_NAMES } from '@/lib/weekly'
import PersonLinkButton, { PersonLinkBadge } from '@/components/PersonLinkButton'
import type { OwnerLink } from '@/lib/actions/links'
import { formatCurrency } from '@/lib/utils'

function dayLabel(key: string, withWeekday = false) {
  const [y, m, d] = key.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  const short = `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`
  return withWeekday ? `${WEEKDAY_NAMES[date.getDay()].slice(0, 3)}, ${short}` : short
}

function todayKey() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

export default function PeopleBoard({ month, people, archived = [], links = [], lastOwnerName = '' }: { month: string; people: PersonOverview[]; archived?: string[]; links?: OwnerLink[]; lastOwnerName?: string }) {
  const linkFor = (name: string) => links.find(link => link.personName.trim().toLowerCase() === name.trim().toLowerCase())
  const totalMonth = people.reduce((sum, person) => sum + Number(person.monthTotal), 0)
  const totalPaid = people.reduce((sum, person) => sum + Math.min(Number(person.paidThisMonth), Number(person.monthTotal)), 0)
  const totalOwed = people.reduce((sum, person) => sum + Number(person.totalOwed), 0)
  const weeklyCount = people.filter(person => person.frequency === 'weekly').length

  if (people.length === 0) {
    return (
      <div className="space-y-5">
        <Card>
          <EmptyState
            title="Ninguém para cobrar"
            text="Quando você registrar um empréstimo do cartão ou um valor a receber, a pessoa aparece aqui."
          />
        </Card>
        <ArchivedPeople names={archived} />
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Summary label="A cobrar neste mês" value={formatCurrency(totalMonth)} tone="text-amber-600 dark:text-amber-400" />
        <Summary label="Já recebido no mês" value={formatCurrency(totalPaid)} tone="text-emerald-600 dark:text-emerald-400" />
        <Summary label="Falta receber no mês" value={formatCurrency(Math.max(totalMonth - totalPaid, 0))} />
        <Summary label="Saldo total devido" value={formatCurrency(totalOwed)} hint={weeklyCount > 0 ? `${weeklyCount} pagando por semana` : undefined} />
      </div>

      <div className="grid lg:grid-cols-2 gap-4 items-start">
        {people.map(person => (
          <PersonCard key={person.personName} month={month} person={person} link={linkFor(person.personName)} lastOwnerName={lastOwnerName} />
        ))}
      </div>

      <ArchivedPeople names={archived} />
    </div>
  )
}

/** Pessoas tiradas da lista: dá para trazer de volta. */
function ArchivedPeople({ names }: { names: string[] }) {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  if (names.length === 0) return null

  const restore = async (personName: string) => {
    setBusy(personName)
    try {
      await restorePerson({ personName })
      router.refresh()
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="panel p-4">
      <button type="button" onClick={() => setOpen(value => !value)} className="flex w-full items-center justify-between gap-2 text-left" aria-expanded={open}>
        <span>
          <span className="font-display font-semibold text-ink dark:text-stone-100">Tiradas da lista</span>
          <span className="ml-2 text-sm text-stone-500 dark:text-stone-400">{names.length} pessoa{names.length === 1 ? '' : 's'}</span>
        </span>
        <svg className={`h-4 w-4 text-stone-400 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
      </button>
      {open && (
        <>
          <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">O histórico delas continua guardado. Se pegarem algo de novo, voltam sozinhas.</p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {names.map(name => (
              <li key={name} className="flex items-center gap-2 rounded-xl border border-black/[0.07] dark:border-white/[0.07] bg-stone-50/80 dark:bg-white/[0.02] pl-3 pr-1 py-1">
                <span className="text-sm text-stone-700 dark:text-stone-200">{name}</span>
                <Button size="sm" variant="ghost" loading={busy === name} onClick={() => restore(name)}>Trazer de volta</Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

function Summary({ label, value, tone = 'text-stone-900 dark:text-stone-50', hint }: { label: string; value: string; tone?: string; hint?: string }) {
  return (
    <div className="rounded-2xl bg-white dark:bg-neutral-900 border border-black/[0.07] dark:border-white/[0.07] p-4 shadow-soft">
      <p className="eyebrow">{label}</p>
      <p className={`mt-1 text-xl sm:text-2xl figure ${tone}`}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">{hint}</p>}
    </div>
  )
}

function PersonCard({ month, person, link, lastOwnerName }: { month: string; person: PersonOverview; link?: OwnerLink; lastOwnerName: string }) {
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [paymentOpen, setPaymentOpen] = useState(false)
  const [toDelete, setToDelete] = useState<string | null>(null)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [showItems, setShowItems] = useState(false)
  const [paymentDefaults, setPaymentDefaults] = useState<{ date: string; amount?: string }>({ date: todayKey() })

  const total = Number(person.monthTotal)
  const paid = Number(person.paidThisMonth)
  const progress = total > 0 ? Math.min(paid / total, 1) : 0
  const weekly = person.weekly
  const nextSlot = weekly?.slots.find(slot => (slot.status === 'today' || slot.status === 'upcoming') && Number(slot.suggested) > 0)
  const settled = total > 0 && paid >= total
  // Só dá para tirar da lista quem não deve mais nada
  const canArchive = Number(person.totalOwed) <= 0 && Number(person.remainingThisMonth) <= 0

  const archive = async () => {
    setSaving(true)
    setError(null)
    try {
      await archivePerson({ personName: person.personName })
      setArchiveOpen(false)
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível tirar da lista')
      setArchiveOpen(false)
    } finally {
      setSaving(false)
    }
  }

  const changePlan = async (frequency: 'monthly' | 'weekly', weekday = person.weekday) => {
    setSaving(true)
    setError(null)
    try {
      await savePersonPlan({ personName: person.personName, frequency, weekday })
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar')
    } finally {
      setSaving(false)
    }
  }

  const submitPayment = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setSaving(true)
    setError(null)
    try {
      await addPersonPayment({
        personName: person.personName,
        statementMonth: month,
        amount: String(form.get('amount') || ''),
        paymentDate: String(form.get('paymentDate') || todayKey()),
        note: String(form.get('note') || ''),
      })
      setPaymentOpen(false)
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível registrar')
    } finally {
      setSaving(false)
    }
  }

  // Semanas que já passaram sem nenhum pagamento valendo por elas
  const unpaidPast = weekly ? weekly.slots.filter(slot => slot.status === 'past') : []

  const markPastPaid = async () => {
    if (!weekly || unpaidPast.length === 0) return
    setSaving(true)
    setError(null)
    try {
      await addPastWeekPayments({
        personName: person.personName,
        statementMonth: month,
        weeks: unpaidPast.map(slot => ({ date: slot.date, amount: weekly.missedWeekValue })),
      })
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível registrar')
    } finally {
      setSaving(false)
    }
  }

  const openPayment = (date?: string, amount?: string) => {
    setError(null)
    setPaymentDefaults({ date: date ?? todayKey(), amount })
    setPaymentOpen(true)
  }

  const suggested = paymentDefaults.amount ?? (weekly ? (Number(weekly.perWeek) > 0 ? weekly.perWeek : '') : Number(person.remainingThisMonth) > 0 ? person.remainingThisMonth : '')

  return (
    <Card padding={false}>
      <div className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 shrink-0 rounded-full bg-primary-100 dark:bg-primary-900/40 text-primary-700 dark:text-primary-300 flex items-center justify-center font-semibold">
              {person.personName.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-stone-900 dark:text-stone-100 truncate">{person.personName}</p>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                {person.loanCount > 0 && `${person.loanCount} empréstimo(s)`}
                {person.loanCount > 0 && person.receivableCount > 0 && ' · '}
                {person.receivableCount > 0 && `${person.receivableCount} a receber`}
                {Number(person.totalOwed) > 0 && ` · deve no total ${formatCurrency(person.totalOwed)}`}
              </p>
              {link && <p className="mt-1"><PersonLinkBadge link={link} /></p>}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {canArchive && (
              <button
                type="button"
                onClick={() => setArchiveOpen(true)}
                className="p-2 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/20 dark:hover:text-rose-400"
                title="Tirar da lista (não deve mais nada)"
                aria-label={`Tirar ${person.personName} da lista`}
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
              </button>
            )}
            <PersonLinkButton personName={person.personName} link={link} lastOwnerName={lastOwnerName} />
            <ExportLoansButton month={month} borrowerName={person.personName} />
          </div>
        </div>
        <ConfirmModal
          isOpen={archiveOpen}
          onClose={() => setArchiveOpen(false)}
          onConfirm={archive}
          loading={saving}
          title={`Tirar ${person.personName} da lista?`}
          message="Ela não deve mais nada. Os pagamentos e empréstimos antigos continuam guardados, e se ela pegar algo de novo volta para a lista sozinha. Você também pode trazer de volta em “Tiradas da lista”."
          confirmText="Tirar da lista"
        />

        {/* Como paga */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-black/[0.045] dark:bg-white/[0.05] p-1 text-sm">
            {(['monthly', 'weekly'] as const).map(option => (
              <button
                key={option}
                type="button"
                disabled={saving}
                onClick={() => option !== person.frequency && changePlan(option)}
                className={`px-3 py-1.5 rounded-lg font-medium ${
                  person.frequency === option
                    ? 'bg-white text-ink shadow-soft dark:bg-white/[0.1] dark:text-white'
                    : 'text-stone-500 dark:text-stone-400'
                }`}
              >
                {option === 'monthly' ? 'Paga por mês' : 'Paga por semana'}
              </button>
            ))}
          </div>
          {person.frequency === 'weekly' && (
            <select
              aria-label="Dia da semana"
              value={person.weekday}
              disabled={saving}
              onChange={(e) => changePlan('weekly', Number(e.target.value))}
              className="field !w-auto !py-1.5"
            >
              {WEEKDAY_NAMES.map((name, index) => (
                <option key={name} value={index}>toda {name}</option>
              ))}
            </select>
          )}
        </div>

        {/* Valores do mês */}
        <div className="mt-4 grid grid-cols-3 gap-3">
          <div>
            <p className="text-xs text-stone-500 dark:text-stone-400">Do mês</p>
            <p className="font-semibold tabular-nums text-stone-900 dark:text-stone-100">{formatCurrency(person.monthTotal)}</p>
          </div>
          <div>
            <p className="text-xs text-stone-500 dark:text-stone-400">Recebido</p>
            <p className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{formatCurrency(person.paidThisMonth)}</p>
          </div>
          <div>
            <p className="text-xs text-stone-500 dark:text-stone-400">Falta</p>
            <p className={`font-semibold tabular-nums ${settled ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
              {settled ? 'Quitado' : formatCurrency(person.remainingThisMonth)}
            </p>
          </div>
        </div>
        {total > 0 && (
          <div className="mt-3 h-2 rounded-full bg-stone-100 dark:bg-neutral-800 overflow-hidden" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${progress * 100}%` }} />
          </div>
        )}

        {/* Plano semanal */}
        {weekly && (
          <div className="mt-4 rounded-xl border border-primary-200 dark:border-primary-900/60 bg-primary-50/70 dark:bg-primary-950/30 p-4">
            {Number(weekly.remaining) <= 0 ? (
              <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">Tudo pago até o fechamento de {dayLabel(weekly.deadline)}.</p>
            ) : weekly.remainingSlots === 0 ? (
              <p className="text-sm text-stone-700 dark:text-stone-200">
                O fechamento ({dayLabel(weekly.deadline)}) já passou e ainda faltam <strong className="tabular-nums">{formatCurrency(weekly.remaining)}</strong>.
              </p>
            ) : (
              <>
                <p className="text-xs font-medium uppercase tracking-wide text-primary-700 dark:text-primary-300">
                  Cobrar {nextSlot?.status === 'today' ? 'hoje' : `na próxima ${WEEKDAY_NAMES[weekly.weekday]}`}
                  {nextSlot && ` (${dayLabel(nextSlot.date)})`}
                </p>
                <div className="mt-1 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
                  <p className="text-3xl font-semibold tabular-nums text-stone-900 dark:text-stone-50">
                    {formatCurrency(weekly.perWeek)}
                    <span className="ml-1 text-sm font-normal text-stone-500 dark:text-stone-400">por semana</span>
                  </p>
                  <div className="text-right">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-stone-500 dark:text-stone-400">Precisa entrar até {dayLabel(weekly.deadline)}</p>
                    <p className="font-semibold tabular-nums text-stone-900 dark:text-stone-100">{formatCurrency(weekly.remaining)}</p>
                  </div>
                </div>
                <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">
                  {weekly.remainingSlots === 1 ? 'Última' : `${weekly.remainingSlots}`} {weekly.remainingSlots === 1 ? WEEKDAY_NAMES[weekly.weekday] : `${WEEKDAY_NAMES[weekly.weekday]}s`} até o fechamento em {dayLabel(weekly.deadline)}
                  {person.deadlineCard ? ` (${person.deadlineCard})` : ''} · do mês {formatCurrency(weekly.total)}, já pago {formatCurrency(weekly.paid)}.
                </p>
                {weekly.missedWeeks > 0 && (
                  <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                    {weekly.missedWeeks === 1 ? '1 semana passou' : `${weekly.missedWeeks} semanas passaram`} sem pagamento registrado ({formatCurrency(weekly.missedWeekValue)} cada, {formatCurrency(weekly.behind)} no total). Esse valor já está somado nas próximas semanas.
                  </p>
                )}
              </>
            )}
            {weekly.slots.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {weekly.slots.map(slot => {
                  const paidSlot = slot.status === 'paid'
                  if (slot.status === 'past') {
                    return (
                      <button
                        key={slot.date}
                        type="button"
                        onClick={() => openPayment(slot.date, weekly.missedWeekValue)}
                        className="chip bg-stone-200/70 text-stone-500 dark:bg-neutral-800 dark:text-stone-400 hover:bg-stone-300/70 dark:hover:bg-neutral-700"
                        title="Já passou sem pagamento registrado. Clique para registrar."
                      >
                        {dayLabel(slot.date)} · sem registro
                      </button>
                    )
                  }
                  return (
                    <span
                      key={slot.date}
                      className={`chip ${
                        paidSlot
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                          : slot.status === 'today'
                            ? 'bg-primary-600 text-white'
                            : 'bg-white text-stone-700 dark:bg-neutral-900 dark:text-stone-200 border border-stone-200 dark:border-neutral-700'
                      }`}
                      title={paidSlot ? `Pago: ${formatCurrency(slot.paid ?? '0')}` : `Sugestão: ${formatCurrency(slot.suggested)}`}
                    >
                      {dayLabel(slot.date)}
                      {paidSlot
                        ? <span className="tabular-nums">· {formatCurrency(slot.paid ?? '0')} ✓</span>
                        : Number(slot.suggested) > 0 && <span className="tabular-nums opacity-80">· {formatCurrency(slot.suggested)}</span>}
                    </span>
                  )
                })}
              </div>
            )}
            {unpaidPast.length > 0 && Number(weekly.missedWeekValue) > 0 && (
              <div className="mt-3">
                <Button size="sm" variant="secondary" loading={saving} onClick={markPastPaid}>
                  Marcar {unpaidPast.length === 1 ? 'a semana anterior' : `as ${unpaidPast.length} semanas anteriores`} como paga{unpaidPast.length === 1 ? '' : 's'} ({formatCurrency(weekly.missedWeekValue)} cada)
                </Button>
              </div>
            )}
          </div>
        )}

        {!weekly && total > 0 && (
          <p className="mt-3 text-xs text-stone-500 dark:text-stone-400">
            Prazo: fechamento em {dayLabel(person.deadline)}{person.deadlineCard ? ` (${person.deadlineCard})` : ''}.
          </p>
        )}

        {/* Pagamentos recebidos */}
        {person.payments.length > 0 && (
          <div className="mt-4">
            <p className="text-xs font-medium text-stone-500 dark:text-stone-400 mb-1.5">Recebido neste mês</p>
            <div className="divide-y divide-stone-100 dark:divide-neutral-800 rounded-xl border border-stone-100 dark:border-neutral-800">
              {person.payments.map(payment => (
                <div key={payment.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span className="text-stone-600 dark:text-stone-300">
                    {dayLabel(payment.paymentDate, true)}
                    {payment.note && <span className="text-stone-400"> · {payment.note}</span>}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="font-medium tabular-nums text-emerald-600 dark:text-emerald-400">{formatCurrency(payment.amount)}</span>
                    <button type="button" onClick={() => setToDelete(payment.id)} className="text-xs text-stone-400 hover:text-rose-600" aria-label="Apagar pagamento">
                      ✕
                    </button>
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {error && <p className="mt-3 text-sm text-rose-600 dark:text-rose-400">{error}</p>}

        <div className="mt-4 flex flex-wrap gap-2">
          <Button size="sm" onClick={() => openPayment()}>Registrar pagamento</Button>
          {person.charges.length > 0 && (
            <Button size="sm" variant="secondary" onClick={() => setShowItems(value => !value)}>
              {showItems ? 'Esconder itens' : `Ver itens (${person.charges.length})`}
            </Button>
          )}
        </div>

        {showItems && <PersonCharges charges={person.charges} />}
      </div>

      <Modal
        isOpen={paymentOpen}
        onClose={() => setPaymentOpen(false)}
        title={`Pagamento de ${person.personName}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPaymentOpen(false)}>Cancelar</Button>
            <Button type="submit" form={`person-payment-${person.personName}`} loading={saving}>Registrar</Button>
          </>
        }
      >
        <form key={`${paymentDefaults.date}-${paymentDefaults.amount ?? ''}`} id={`person-payment-${person.personName}`} onSubmit={submitPayment} className="space-y-4">
          <div className="rounded-xl bg-stone-50 dark:bg-neutral-800/60 p-3 text-sm text-stone-600 dark:text-stone-300">
            Falta {formatCurrency(person.remainingThisMonth)} da fatura deste mês.
            {weekly && Number(weekly.perWeek) > 0 && <> Sugestão da semana: <strong>{formatCurrency(weekly.perWeek)}</strong>.</>}
          </div>
          <Input id="amount" name="amount" type="number" step="0.01" min="0.01" label="Valor recebido" defaultValue={suggested} required />
          <Input id="paymentDate" name="paymentDate" type="date" label="Data" defaultValue={paymentDefaults.date} required />
          <Input id="note" name="note" label="Observação" placeholder="Opcional (ex.: pix)" />
          {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
        </form>
      </Modal>

      <ConfirmModal
        isOpen={!!toDelete}
        onClose={() => setToDelete(null)}
        onConfirm={async () => {
          if (!toDelete) return
          setSaving(true)
          try {
            await deletePersonPayment(toDelete)
            setToDelete(null)
            router.refresh()
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Não foi possível apagar')
          } finally {
            setSaving(false)
          }
        }}
        title="Apagar pagamento"
        message="O valor volta a contar como não recebido neste mês."
        confirmText="Apagar"
        loading={saving}
      />
    </Card>
  )
}
