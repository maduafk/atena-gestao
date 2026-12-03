import { Suspense } from 'react'
import Link from 'next/link'
import Navbar from '@/components/Navbar'
import MonthSelector from '@/components/MonthSelector'
import MonthSpreadsheet from '@/components/MonthSpreadsheet'
import Card, { CardStat, EmptyState } from '@/components/ui/Card'
import ActivityList from '@/components/ActivityList'
import ExportLoansButton from '@/components/ExportLoansButton'
import BudgetCard from '@/components/BudgetCard'
import { getDashboardData, getRecommendedStatementMonth } from '@/lib/actions/dashboard'
import { getPeopleOverview } from '@/lib/actions/people'
import { getMyDebts, getMyLinkInvites } from '@/lib/actions/links'
import MyDebts from '@/components/MyDebts'
import { getCategoryTotals } from '@/lib/actions/reports'
import { getMonthlyBudget } from '@/lib/actions/budget'
import { syncSubscriptions } from '@/lib/actions/subscriptions'
import { getOnboardingStatus } from '@/lib/actions/onboarding'
import AutoPayNotices from '@/components/AutoPayNotices'
import { getAutoPayNotices, syncAutoPaidStatements } from '@/lib/actions/autopay'
import OnboardingChecklist from '@/components/OnboardingChecklist'
import { TutorialAutoOpen } from '@/components/Tutorial'
import { WEEKDAY_NAMES } from '@/lib/weekly'
import { formatCurrency, formatDateDisplay } from '@/lib/utils'
import { getSession } from '@/lib/auth'

export const dynamic = 'force-dynamic'

interface DashboardPageProps {
  searchParams: Promise<{ month?: string }>
}

export default async function DashboardPage({ searchParams }: DashboardPageProps) {
  const params = await searchParams
  const session = await getSession()
  // Mês recomendado pelo fechamento dos cartões, não só o mês do calendário
  const recommendedMonth = await getRecommendedStatementMonth()
  const currentMonth = params.month || recommendedMonth

  return (
    <div className="min-h-screen">
      <Navbar isAdmin={session?.isAdmin} />
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
          <h1 className="page-title">Visão geral</h1>
          <Suspense fallback={<div className="h-11 w-56 bg-stone-200 dark:bg-neutral-800 rounded-2xl animate-pulse" />}>
            <MonthSelector currentMonth={currentMonth} />
          </Suspense>
        </div>

        <Suspense fallback={<DashboardSkeleton />}>
          <DashboardContent month={currentMonth} chosenMonth={params.month} />
        </Suspense>
      </main>
    </div>
  )
}

async function DashboardContent({ month, chosenMonth }: { month: string; chosenMonth?: string }) {
  // Lança as assinaturas do mês antes de somar.
  await syncSubscriptions()
  // Faturas vencidas em aberto viram pagas (com aviso para corrigir).
  await syncAutoPaidStatements()
  const [data, people, categories, budget, onboarding, autoPayNotices, linkInvites, myDebts] = await Promise.all([
    getDashboardData(month),
    getPeopleOverview(month),
    getCategoryTotals(month),
    getMonthlyBudget(month),
    getOnboardingStatus(),
    getAutoPayNotices(),
    getMyLinkInvites(),
    // Quem deve: segue o mês escolhido em cima; sem escolha, o mês atual de quem cobra.
    getMyDebts(chosenMonth),
  ])

  const spent = Number(data.totalCreditSpending) + Number(data.totalDebitSpending)
  const maxCategory = Number(categories[0]?.amount || 0)
  const monthCharges = people.reduce((sum, person) => sum + Number(person.monthTotal), 0)
  const monthReceived = people.reduce((sum, person) => sum + Math.min(Number(person.paidThisMonth), Number(person.monthTotal)), 0)
  const totalOwed = people.reduce((sum, person) => sum + Number(person.totalOwed), 0)

  return (
    <div className="space-y-5">
      <MyDebts invites={linkInvites} debts={myDebts} />
      <AutoPayNotices notices={autoPayNotices} />
      <OnboardingChecklist status={onboarding} />
      <TutorialAutoOpen firstTime={!onboarding.hasCard} />

      {/* Saldo e números do mês */}
      <div className="grid lg:grid-cols-3 gap-4">
        <div className="relative isolate overflow-hidden rounded-2xl p-5 sm:p-6 bg-ink text-white shadow-soft-lg ring-1 ring-white/[0.06]">
          {/* brilho verde e a nota da marca, de enfeite */}
          <div aria-hidden="true" className="pointer-events-none absolute -top-24 -right-16 -z-10 h-64 w-64 rounded-full bg-primary-400/25 blur-3xl" />
          <img src="/brand/coins-white.png" alt="" aria-hidden="true" className="pointer-events-none absolute -right-4 -bottom-6 -z-10 h-32 w-32 rotate-12 opacity-[0.14]" />
          <div className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-primary-400 shadow-[0_0_0_4px_rgb(126_217_87/0.18)]" aria-hidden="true" />
            <p className="font-mono text-[10.5px] font-medium uppercase tracking-[0.12em] text-white/60">Saldo do mês</p>
          </div>
          <p className={`mt-3 figure text-[2.7rem] leading-none ${Number(data.balance) < 0 ? 'text-rose-400' : 'text-primary-400'}`}>{formatCurrency(data.balance)}</p>
          <p className="mt-2.5 text-xs text-white/50">Receitas − gastos do mês (o que falta da fatura já sai daqui)</p>
          {Number(data.billFunding) > 0 && (
            <p className="mt-1 text-xs text-white/50">
              <span className="figure text-white/80">{formatCurrency(data.billFunding)}</span> entrou só para pagar fatura
            </p>
          )}
          <div className="mt-6 rounded-xl bg-white/[0.06] ring-1 ring-white/[0.08] px-3.5 py-2.5 flex items-center justify-between text-sm backdrop-blur">
            <span className="text-white/70">Saldo acumulado</span>
            <span className={`figure ${Number(data.accumulatedBalance) >= 0 ? 'text-white' : 'text-rose-300'}`}>{formatCurrency(data.accumulatedBalance)}</span>
          </div>
        </div>
        <Card className="lg:col-span-2">
          <div className="grid grid-cols-2 gap-x-4 gap-y-5">
            <CardStat label="Receitas" value={formatCurrency(data.totalIncome)} variant="success" />
            <CardStat label="Total gasto" value={formatCurrency(spent)} hint={`cartão ${formatCurrency(data.totalCreditSpending)} · débito ${formatCurrency(data.totalDebitSpending)}`} />
            <CardStat label="Pago nas faturas" value={formatCurrency(data.totalPaidTowardsCards)} variant="success" />
            <CardStat label="Faturas em aberto" value={formatCurrency(data.totalOpenOnCards)} variant={Number(data.totalOpenOnCards) > 0 ? 'warning' : 'default'} />
          </div>
        </Card>
      </div>

      <div className="grid lg:grid-cols-2 gap-4 items-start">
        <BudgetCard month={month} budget={budget} spent={spent} />
        <Card
          title="Por categoria"
          subtitle="Cartão e débito deste mês"
          action={<Link href={`/analytics?month=${month}&period=1`} className="text-sm font-medium text-primary-600 dark:text-primary-400">Detalhes →</Link>}
        >
          {categories.length === 0 ? (
            <p className="text-sm text-stone-500 dark:text-stone-400">Nenhum gasto neste mês.</p>
          ) : (
            <ul className="space-y-2.5">
              {categories.slice(0, 7).map(item => (
                <li key={item.category}>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-stone-700 dark:text-stone-200">{item.category}</span>
                    <span className="tabular-nums font-medium text-stone-900 dark:text-stone-100">{formatCurrency(item.amount)}</span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-stone-100 dark:bg-neutral-800 overflow-hidden">
                    <div className="h-full rounded-full bg-primary-600 dark:bg-primary-400" style={{ width: `${maxCategory > 0 ? (Number(item.amount) / maxCategory) * 100 : 0}%` }} />
                  </div>
                </li>
              ))}
              {categories.length > 7 && <li className="text-xs text-stone-500 dark:text-stone-400">+ {categories.length - 7} categorias</li>}
            </ul>
          )}
        </Card>
      </div>

      {/* Cartões */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-display text-lg font-semibold tracking-[-0.01em] text-ink dark:text-stone-100">Faturas do mês</h2>
          <Link href="/cards" className="text-sm text-primary-600 dark:text-primary-400 font-medium">Ver cartões →</Link>
        </div>
        {data.cards.length === 0 ? (
          <Card>
            <EmptyState title="Nenhum cartão cadastrado" text="Cadastre o cartão primeiro: é com ele que as faturas e as compras parceladas funcionam." action={<Link href="/cards?novo=1" className="text-primary-600 dark:text-primary-400 font-medium">Cadastrar cartão</Link>} />
          </Card>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {data.cards.map(card => {
              const total = Number(card.statementTotal)
              const paidRatio = total > 0 ? Math.min(Number(card.paidTotal) / total, 1) : 0
              const open = Number(card.openTotal) > 0
              return (
                <Link key={card.id} href={`/cards/${card.id}?month=${month}`} className="block panel hover-lift p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="h-5 w-7 shrink-0 rounded-md ring-1 ring-inset ring-black/10 dark:ring-white/15 shadow-sm" style={{ backgroundColor: card.color }} />
                      <h3 className="font-display font-semibold text-ink dark:text-stone-100 truncate">{card.name}</h3>
                    </div>
                    <span className={`chip ${open ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'}`}>
                      {open ? 'Em aberto' : total > 0 ? 'Paga' : 'Sem gastos'}
                    </span>
                  </div>
                  <p className="mt-3 figure text-2xl text-ink dark:text-stone-50">{formatCurrency(card.statementTotal)}</p>
                  <div className="mt-3 h-1.5 rounded-full bg-black/[0.06] dark:bg-white/[0.08] overflow-hidden">
                    <div className="h-full rounded-full bg-primary-500 dark:bg-primary-400" style={{ width: `${paidRatio * 100}%` }} />
                  </div>
                  <div className="mt-2 flex justify-between text-xs text-stone-500 dark:text-stone-400">
                    <span>Pago <span className="tabular-nums text-emerald-600 dark:text-emerald-400">{formatCurrency(card.paidTotal)}</span> · aberto <span className="tabular-nums text-amber-600 dark:text-amber-400">{formatCurrency(card.openTotal)}</span></span>
                    <span>vence {formatDateDisplay(card.dueDate).slice(0, 5)}</span>
                  </div>
                </Link>
              )
            })}
          </div>
        )}
      </section>

      {/* Cobranças */}
      {people.length > 0 && (
        <Card
          title="Cobranças do mês"
          subtitle={`${people.length} pessoa(s) · deve no total ${formatCurrency(totalOwed)}${data.loansEnabled ? ` · empréstimos ${formatCurrency(data.totalLoansOwed || '0')}` : ''}`}
          action={<Link href={`/people?month=${month}`} className="text-sm font-medium text-primary-600 dark:text-primary-400">Abrir cobranças →</Link>}
          padding={false}
        >
          <div className="px-5 pb-3 grid grid-cols-3 gap-3 text-sm">
            <div><p className="eyebrow">A cobrar</p><p className="font-semibold tabular-nums text-amber-600 dark:text-amber-400">{formatCurrency(monthCharges)}</p></div>
            <div><p className="eyebrow">Recebido</p><p className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{formatCurrency(monthReceived)}</p></div>
            <div><p className="eyebrow">Falta</p><p className="font-semibold tabular-nums text-stone-900 dark:text-stone-100">{formatCurrency(Math.max(monthCharges - monthReceived, 0))}</p></div>
          </div>
          <ul className="divide-y divide-stone-100 dark:divide-neutral-800 border-t border-stone-100 dark:border-neutral-800">
            {people.slice(0, 5).map(person => {
              const next = person.weekly?.slots.find(slot => (slot.status === 'today' || slot.status === 'upcoming') && Number(slot.suggested) > 0)
              return (
                <li key={person.personName} className="flex items-center gap-3 px-5 py-3">
                  <div className="h-9 w-9 shrink-0 rounded-full bg-primary-400/20 text-primary-800 dark:text-primary-300 ring-1 ring-inset ring-primary-500/25 flex items-center justify-center font-display text-sm font-semibold">
                    {person.personName.charAt(0).toUpperCase()}
                  </div>
                  <Link href={`/people?month=${month}`} className="min-w-0 flex-1">
                    <p className="font-medium text-stone-900 dark:text-stone-100 truncate">{person.personName}</p>
                    <p className="text-xs text-stone-500 dark:text-stone-400 truncate">
                      {person.weekly
                        ? Number(person.weekly.remaining) > 0
                          ? `${formatCurrency(person.weekly.perWeek)} ${next?.status === 'today' ? 'hoje' : `por ${WEEKDAY_NAMES[person.weekday]}`} · ${person.weekly.remainingSlots} até o fechamento`
                          : 'Semanal · em dia'
                        : Number(person.monthTotal) > 0 ? `Mensal · ${person.charges.length} item(ns)` : 'Sem parcela este mês'}
                    </p>
                  </Link>
                  <div className="text-right">
                    <p className={`font-semibold tabular-nums ${Number(person.remainingThisMonth) > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                      {Number(person.monthTotal) > 0 ? formatCurrency(person.remainingThisMonth) : '—'}
                    </p>
                    <p className="text-[11px] text-stone-500 dark:text-stone-400">{Number(person.monthTotal) > 0 ? `de ${formatCurrency(person.monthTotal)}` : ''}</p>
                  </div>
                  <ExportLoansButton month={month} borrowerName={person.personName} />
                </li>
              )
            })}
          </ul>
          {people.length > 5 && (
            <Link href={`/people?month=${month}`} className="block px-5 py-3 border-t border-stone-100 dark:border-neutral-800 text-sm font-medium text-primary-600 dark:text-primary-400">
              Ver mais {people.length - 5} pessoa(s) →
            </Link>
          )}
        </Card>
      )}

      <MonthSpreadsheet month={month} />

      <details className="panel group">
        <summary className="cursor-pointer list-none flex items-center justify-between px-5 py-4">
          <span>
            <span className="block font-display font-semibold text-ink dark:text-stone-100">Últimos lançamentos</span>
            <span className="block text-xs text-stone-500 dark:text-stone-400">Os 10 que entraram por último</span>
          </span>
          <span className="text-stone-400 transition-transform group-open:rotate-180" aria-hidden="true">▾</span>
        </summary>
        <div className="px-5 pb-5">
          <ActivityList activities={data.recentActivity} />
        </div>
      </details>
    </div>
  )
}

function DashboardSkeleton() {
  return (
    <div className="space-y-5">
      <div className="grid lg:grid-cols-3 gap-4">
        <div className="h-44 rounded-2xl bg-stone-200 dark:bg-neutral-800 animate-pulse" />
        <div className="lg:col-span-2 h-44 rounded-2xl bg-white dark:bg-neutral-900 animate-pulse" />
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="h-48 rounded-2xl bg-white dark:bg-neutral-900 animate-pulse" />
        <div className="h-48 rounded-2xl bg-white dark:bg-neutral-900 animate-pulse" />
      </div>
    </div>
  )
}
