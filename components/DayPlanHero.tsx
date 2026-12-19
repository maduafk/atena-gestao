'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import Modal from '@/components/ui/Modal'
import Button from '@/components/ui/Button'
import Input from '@/components/ui/Input'
import { adjustBalance } from '@/lib/actions/plan'
import type { DayPlan } from '@/lib/plan-data'
import { shortDay } from '@/lib/brazil-time'
import { formatCurrency } from '@/lib/utils'

/** O que o gato acha do dia. */
function catSays(plan: DayPlan) {
  const left = Number(plan.left)
  const perDay = Number(plan.perDay)
  if (Number(plan.short) > 0) return 'Segura a carteira. Do jeito que está, vai faltar.'
  if (perDay === 0) return 'Hoje é dia de marmita. 🍱'
  if (left < 0) return 'Passou do combinado de hoje. Amanhã a gente compensa.'
  if (Number(plan.spentToday) === 0) return 'Nada gasto hoje. O gato aprova. 😼'
  if (left < perDay * 0.25) return 'Tá quase no limite de hoje, hein.'
  return 'Tá no controle. Pode seguir. 😺'
}

export default function DayPlanHero({ plan, owedToMe = 0 }: { plan: DayPlan; owedToMe?: number }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const left = Number(plan.left)
  const perDay = Number(plan.perDay)
  const spentToday = Number(plan.spentToday)
  const usedRatio = perDay > 0 ? Math.min(spentToday / perDay, 1) : spentToday > 0 ? 1 : 0
  // Nunca anotou a conta: sem saber quanto tem, "falta dinheiro para a fatura" seria mentira.
  const empty = !plan.started
  const short = Number(plan.short) > 0
  const expectsIncome = plan.upcoming.some(item => item.kind === 'in')

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setSaving(true)
    setError(null)
    const amount = String(new FormData(e.currentTarget).get('amount') || '')
    const result: { error?: string } = await adjustBalance(amount).catch(() => ({ error: 'Não foi possível salvar. Tente de novo.' }))
    setSaving(false)
    if (result.error) return setError(result.error)
    setOpen(false)
    router.refresh()
  }

  const until = plan.nextIncome
    ? `até entrar ${plan.nextIncome.label} (${shortDay(plan.nextIncome.date)})`
    : plan.byBudget ? 'para caber no seu teto do mês' : `para durar até ${shortDay(plan.until)}`

  return (
    <div className="relative isolate flex flex-col overflow-hidden rounded-2xl p-5 sm:p-6 bg-ink text-white shadow-soft-lg ring-1 ring-white/[0.06]">
      <div aria-hidden="true" className="pointer-events-none absolute -top-24 -right-16 -z-10 h-64 w-64 rounded-full bg-primary-400/25 blur-3xl" />
      <img src="/brand/coins-white.png" alt="" aria-hidden="true" className="pointer-events-none absolute -right-4 -bottom-6 -z-10 h-32 w-32 rotate-12 opacity-[0.14]" />

      <div className="flex items-center gap-2">
        <span className="h-1.5 w-1.5 rounded-full bg-primary-400 shadow-[0_0_0_4px_rgb(126_217_87/0.18)]" aria-hidden="true" />
        <p className="font-mono text-[10.5px] font-medium uppercase tracking-[0.12em] text-white/60">{empty ? 'Vamos começar' : 'Dá para gastar hoje'}</p>
      </div>

      {empty ? (
        <div className="mt-3 flex-1">
          <p className="font-display text-2xl font-semibold leading-tight">Quanto você tem na conta agora?</p>
          <p className="mt-2 text-sm text-white/60">Com isso e suas contas fixas, aqui aparece quanto dá para gastar por dia.</p>
          <Button className="mt-4" onClick={() => setOpen(true)}>Dizer meu saldo</Button>
        </div>
      ) : (
        <div className="flex-1">
          <p className={`mt-3 figure text-[2.7rem] leading-none ${left < 0 ? 'text-rose-400' : 'text-primary-400'}`}>{formatCurrency(left)}</p>
          <p className="mt-2 text-xs text-white/60">
            {short
              ? <>Faltam <span className="figure text-rose-300">{formatCurrency(plan.short)}</span> para {Number(plan.openBills) > 0 ? 'a fatura e as contas' : 'as contas'} dos próximos dias</>
              : <><span className="figure text-white/85">{formatCurrency(perDay)}</span> por dia, {until}</>}
          </p>
          {perDay > 0 && (
            <div className="mt-3">
              <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div className={`h-full rounded-full ${left < 0 ? 'bg-rose-400' : 'bg-primary-400'}`} style={{ width: `${usedRatio * 100}%` }} />
              </div>
              <p className="mt-1.5 text-[11px] text-white/50">{spentToday > 0 ? `Hoje já saiu ${formatCurrency(spentToday)}` : 'Hoje ainda não saiu nada'}</p>
            </div>
          )}
          {short && !expectsIncome ? (
            <p className="mt-3 text-sm text-white/80">
              Tem salário para cair? <Link href="/account#fixas" className="font-semibold text-primary-300 hover:underline">Cadastre em entradas fixas</Link> e a conta muda.
            </p>
          ) : <p className="mt-3 text-sm text-white/80">{catSays(plan)}</p>}
          {short && owedToMe > 0 && <p className="mt-1.5 text-xs text-white/60">E ainda te devem {formatCurrency(owedToMe)} este mês.</p>}
        </div>
      )}

      {!empty && <div className="mt-5 rounded-xl bg-white/[0.06] ring-1 ring-white/[0.08] px-3.5 py-2.5 text-sm backdrop-blur">
        <div className="flex items-center justify-between gap-2">
          <span className="text-white/70">Na conta agora</span>
          <span className="flex items-center gap-2">
            <span className={`figure ${Number(plan.cash) < 0 ? 'text-rose-300' : 'text-white'}`}>{formatCurrency(plan.cash)}</span>
            <button type="button" onClick={() => { setError(null); setOpen(true) }} className="rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-primary-300 hover:bg-white/10" title="Deixar igual ao saldo do banco">
              Acertar
            </button>
          </span>
        </div>
        {(Number(plan.saved) > 0 || Number(plan.openBills) > 0) && (
          <p className="mt-1 text-[11px] text-white/50">
            Separado:{' '}
            {Number(plan.openBills) > 0 && <>{formatCurrency(plan.openBills)} para fatura</>}
            {Number(plan.saved) > 0 && Number(plan.openBills) > 0 && ' · '}
            {Number(plan.saved) > 0 && <Link href="/account/goals" className="underline decoration-white/30 underline-offset-2 hover:text-white">{formatCurrency(plan.saved)} nos cofrinhos</Link>}
          </p>
        )}
      </div>}

      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        title="Acertar o saldo"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button type="submit" form="balance-form" loading={saving}>Salvar</Button>
          </>
        }
      >
        <form id="balance-form" onSubmit={submit} className="space-y-3 text-ink dark:text-stone-100">
          <Input id="balance-amount" name="amount" type="number" step="0.01" label="Quanto tem na conta agora" placeholder="0.00" hint="Olhe no app do banco e copie o valor." autoFocus required />
          {Number(plan.saved) > 0 && <p className="text-xs text-stone-500 dark:text-stone-400">Conte junto os {formatCurrency(plan.saved)} que estão nos seus cofrinhos.</p>}
          <p className="text-xs text-stone-500 dark:text-stone-400">A diferença entra na Conta como “Ajuste de saldo”. Dá para apagar lá se errar.</p>
          {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
        </form>
      </Modal>
    </div>
  )
}
