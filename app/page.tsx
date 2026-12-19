import { Suspense } from 'react'
import Link from 'next/link'
import Navbar from '@/components/Navbar'
import MonthSelector from '@/components/MonthSelector'
import MonthSpreadsheet from '@/components/MonthSpreadsheet'
import Card, { CardStat } from '@/components/ui/Card'
import ActivityList from '@/components/ActivityList'
import CategoryMeter from '@/components/CategoryMeter'
import DayPlanHero from '@/components/DayPlanHero'
import SpendingCalendar from '@/components/SpendingCalendar'
import UpcomingCard from '@/components/UpcomingCard'
import { getDashboardData, getRecommendedStatementMonth } from '@/lib/actions/dashboard'
import { getPeopleOverview } from '@/lib/actions/people'
import { getMyDebts, getMyLinkInvites } from '@/lib/actions/links'
import MyDebts from '@/components/MyDebts'
import { getCategoryTotals } from '@/lib/actions/reports'
import { getAccountSummary, getCardBills } from '@/lib/actions/home'
import { getDayPlan, getSpendingCalendar } from '@/lib/actions/plan'
import { getGoals } from '@/lib/actions/goals'
import { getLimitsMap } from '@/lib/actions/limits'
import { syncSubscriptions } from '@/lib/actions/subscriptions'
import { getOnboardingStatus } from '@/lib/actions/onboarding'
import AutoPayNotices from '@/components/AutoPayNotices'
import { getAutoPayNotices, syncAutoPaidStatements } from '@/lib/actions/autopay'
import OnboardingChecklist from '@/components/OnboardingChecklist'
import { TutorialAutoOpen } from '@/components/Tutorial'
import { brazilToday, shortDay } from '@/lib/brazil-time'
import { formatCurrency } from '@/lib/utils'
import { getSession } from '@/lib/auth'

export const dynamic = 'force-dynamic'

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

interface DashboardPageProps {
  searchParams: Promise<{ month?: string }>
}

export default async function DashboardPage({ searchParams }: DashboardPageProps) {
  const params = await searchParams
  const session = await getSession()
  // O Início segue o calendário, para débito e crédito contarem o mesmo mês. A fatura aberta de cada cartão aparece no quadro dele.
  const chosenMonth = params.month && /^\d{4}-\d{2}$/.test(params.month) ? params.month : undefined
  const currentMonth = chosenMonth || brazilToday().slice(0, 7)

  return (
    <div className="min-h-screen">
      <Navbar isAdmin={session?.isAdmin} />
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
          <h1 className="page-title">Resumo do mês</h1>
          <Suspense fallback={<div className="h-11 w-56 bg-stone-200 dark:bg-neutral-800 rounded-2xl animate-pulse" />}>
            <MonthSelector currentMonth={currentMonth} />
          </Suspense>
        </div>

        <Suspense fallback={<DashboardSkeleton />}>
          <DashboardContent month={currentMonth} chosenMonth={chosenMonth} />
        </Suspense>
      </main>
    </div>
  )
}

async function DashboardContent({ month, chosenMonth }: { month: string; chosenMonth?: string }) {
  const today = brazilToday()
  const isNow = month === today.slice(0, 7)
  // Lança as assinaturas do mês antes de somar.
  await syncSubscriptions()
  // Faturas vencidas em aberto viram pagas (com aviso para corrigir).
  await syncAutoPaidStatements()
  // Lança as contas fixas do mês; antes do resto, para nada somar pela metade.
  const plan = await getDayPlan()
  const data = await getDashboardData(month)
  const [account, bills, people, categories, limits, goals, calendar, onboarding, autoPayNotices, linkInvites, myDebts] = await Promise.all([
    getAccountSummary(month),
    // Sem mês escolhido, cada cartão mostra a fatura que está aberta agora.
    getCardBills(chosenMonth ? month : null),
    getPeopleOverview(chosenMonth ? month : await getRecommendedStatementMonth()),
    getCategoryTotals(month),
    getLimitsMap(),
    getGoals(),
    getSpendingCalendar(month),
    getOnboardingStatus(),
    getAutoPayNotices(),
    getMyLinkInvites(),
    getMyDebts(chosenMonth),
  ])

  const spent = Number(data.totalCreditSpending) + Number(data.totalDebitSpending)
  const maxCategory = Number(categories[0]?.amount || 0)
  // Categoria com limite vem primeiro: é a que a pessoa quer acompanhar.
  const shownCategories = categories.slice().sort((a, b) => Number(Boolean(limits[b.category])) - Number(Boolean(limits[a.category])))
  const toReceive = people.reduce((sum, person) => sum + Number(person.remainingThisMonth), 0)
  const iOwe = myDebts.reduce((sum, debt) => sum + Number(debt.remainingThisMonth), 0)
  const openBills = Number(data.totalOpenOnCards)
  const missing = openBills + (isNow ? Number(plan.toPay) : 0)

  const accountCard = (
        <Card
          title="Conta"
          subtitle={`Débito, Pix e boleto · entrou ${formatCurrency(account.income)} · saiu ${formatCurrency(account.debit)}`}
          action={<Link href={`/account?month=${month}`} className="text-sm font-medium text-primary-600 dark:text-primary-400">Abrir →</Link>}
        >
          {account.entries.length === 0 ? (
            <p className="text-sm text-stone-500 dark:text-stone-400">
              Nada lançado ainda neste mês. <Link href="/account" className="font-medium text-primary-700 dark:text-primary-400 hover:underline">Lançar agora</Link>
            </p>
          ) : (
            <ul className="-my-1 divide-y divide-black/[0.05] dark:divide-white/[0.06]">
              {account.entries.map(entry => (
                <li key={`${entry.kind}-${entry.id}`} className="flex items-center gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-stone-900 dark:text-stone-100">{entry.description}</p>
                    <p className="truncate text-xs text-stone-500 dark:text-stone-400">{shortDay(entry.date)} · {entry.category}{entry.cardName ? ` · 💳 ${entry.cardName}` : ''}</p>
                  </div>
                  <span className={`whitespace-nowrap text-sm font-medium tabular-nums ${entry.kind === 'income' ? 'text-emerald-600 dark:text-emerald-400' : 'text-stone-900 dark:text-stone-100'}`}>
                    {entry.kind === 'income' ? '+' : '−'} {formatCurrency(entry.amount)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
  )

  const cardsCard = bills.length > 0 && (
          <Card title="Cartões de crédito" subtitle="Faturas" action={<Link href="/cards" className="text-sm font-medium text-primary-600 dark:text-primary-400">Abrir →</Link>}>
            <ul className="-my-1 divide-y divide-black/[0.05] dark:divide-white/[0.06]">
              {bills.map(bill => {
                const open = Number(bill.open) > 0
                const status = open ? (bill.closed ? bill.due < today ? `venceu ${shortDay(bill.due)}` : `fechada, vence ${shortDay(bill.due)}` : `fecha ${shortDay(bill.closes)}`) : Number(bill.total) > 0 ? 'paga' : 'sem gastos'
                return (
                  <li key={`${bill.cardId}-${bill.month}`}>
                    <Link href={`/cards/${bill.cardId}?month=${bill.month}`} className="flex items-center gap-3 py-2.5 group">
                      <span className="h-5 w-7 shrink-0 rounded-md ring-1 ring-inset ring-black/10 dark:ring-white/15 shadow-sm" style={{ backgroundColor: bill.color }} aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-stone-900 dark:text-stone-100 group-hover:underline">{bill.name}</p>
                        <p className="truncate text-xs text-stone-500 dark:text-stone-400">{MONTHS[Number(bill.month.slice(5)) - 1]} · {status}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-medium tabular-nums text-stone-900 dark:text-stone-100">{formatCurrency(bill.total)}</p>
                        {open && bill.open !== bill.total && <p className="text-xs tabular-nums text-stone-500 dark:text-stone-400">falta {formatCurrency(bill.open)}</p>}
                      </div>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </Card>
        )

  const upcomingCard = isNow && <UpcomingCard items={plan.upcoming} today={today} />

  const goalsCard = (
        <Card title="Cofrinhos" subtitle={goals.length > 0 ? `${formatCurrency(goals.reduce((sum, goal) => sum + Number(goal.saved), 0))} guardados` : undefined} action={<Link href="/account/goals" className="text-sm font-medium text-primary-600 dark:text-primary-400">{goals.length > 0 ? 'Abrir →' : 'Criar →'}</Link>}>
          {goals.length === 0 ? (
            <p className="text-sm text-stone-500 dark:text-stone-400">Separe um dinheiro para uma viagem, um presente ou a reserva. Ele sai do que dá para gastar.</p>
          ) : (
            <ul className="space-y-3">
              {goals.slice(0, 4).map(goal => (
                <li key={goal.id} className="flex items-center gap-3">
                  <span className="text-xl" aria-hidden="true">{goal.emoji}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="truncate text-stone-800 dark:text-stone-100">{goal.name}</span>
                      <span className="whitespace-nowrap font-medium tabular-nums text-stone-900 dark:text-stone-100">
                        {formatCurrency(goal.saved)}{goal.percent !== null && <span className="font-normal text-stone-500 dark:text-stone-400"> · {goal.percent}%</span>}
                      </span>
                    </div>
                    {goal.percent !== null && (
                      <div className="mt-1 h-1.5 rounded-full bg-black/[0.06] dark:bg-white/[0.08] overflow-hidden">
                        <div className="h-full rounded-full bg-primary-600 dark:bg-primary-400" style={{ width: `${goal.percent}%` }} />
                      </div>
                    )}
                  </div>
                </li>
              ))}
              {goals.length > 4 && <li className="text-xs text-stone-500 dark:text-stone-400">+ {goals.length - 4} cofrinhos</li>}
            </ul>
          )}
        </Card>
  )

  const categoriesCard = (
        <Card
          title="Por categoria"
          subtitle={onboarding.hasCard ? 'Débito e crédito deste mês' : 'Gastos deste mês'}
          action={
            <span className="flex gap-4 text-sm font-medium text-primary-600 dark:text-primary-400">
              <Link href={`/account/limits?month=${month}`}>Limites</Link>
              <Link href={`/analytics?month=${month}&period=1`}>Detalhes →</Link>
            </span>
          }
        >
          {shownCategories.length === 0 ? (
            <p className="text-sm text-stone-500 dark:text-stone-400">Nenhum gasto neste mês.</p>
          ) : (
            <ul className="space-y-2.5">
              {shownCategories.slice(0, 7).map(item => (
                <li key={item.category}><CategoryMeter category={item.category} spent={item.amount} limit={limits[item.category]} max={maxCategory} /></li>
              ))}
              {categories.length > 7 && <li className="text-xs text-stone-500 dark:text-stone-400">+ {categories.length - 7} categorias</li>}
            </ul>
          )}
        </Card>
  )

  // Conta nova ou mês sem nada: calendário vazio só ocuparia espaço.
  const calendarCard = Object.keys(calendar.byDay).length > 0 || (isNow && calendar.firstDay) ? <SpendingCalendar data={calendar} today={today} /> : null

  return (
    <div className="space-y-5">
      <MyDebts invites={linkInvites} debts={[]} />
      <AutoPayNotices notices={autoPayNotices} />
      <OnboardingChecklist status={onboarding} />
      <TutorialAutoOpen firstTime={!onboarding.hasCard && !onboarding.hasEntries} />

      {/* O mês num olhar */}
      <div className="grid lg:grid-cols-3 gap-4">
        {isNow ? <DayPlanHero plan={plan} owedToMe={toReceive} /> : <MonthBalanceHero balance={data.balance} accumulated={data.accumulatedBalance} billFunding={data.billFunding} />}
        <Card className="lg:col-span-2 flex flex-col justify-center">
          <div className="grid grid-cols-2 gap-x-4 gap-y-5">
            <CardStat label="Entrou" value={formatCurrency(data.totalIncome)} variant="success" hint={isNow && Number(plan.toReceive) > 0 ? `${formatCurrency(plan.toReceive)} ainda vai cair` : undefined} />
            <CardStat label="Saiu" value={formatCurrency(spent)} hint={onboarding.hasCard ? `débito ${formatCurrency(data.totalDebitSpending)} · crédito ${formatCurrency(data.totalCreditSpending)}` : undefined} />
            <CardStat
              label={isNow ? 'Sobra no mês' : 'Faturas em aberto'}
              value={formatCurrency(isNow ? data.balance : openBills)}
              variant={isNow ? (Number(data.balance) < 0 ? 'danger' : 'default') : openBills > 0 ? 'warning' : 'default'}
              hint={isNow ? [
                Number(data.accumulatedBalance) !== Number(data.balance) ? `acumulado ${formatCurrency(data.accumulatedBalance)}` : '',
                Number(data.billFunding) > 0 ? `${formatCurrency(data.billFunding)} entrou só para pagar fatura` : '',
              ].filter(Boolean).join(' · ') : undefined}
            />
            {isNow
              ? <CardStat label="Falta pagar no mês" value={formatCurrency(missing)} variant={missing > 0 ? 'warning' : 'default'} hint={onboarding.hasCard ? `contas ${formatCurrency(plan.toPay)} · faturas ${formatCurrency(openBills)}` : 'contas fixas e o que está marcado'} />
              : <CardStat label="Pago nas faturas" value={formatCurrency(data.totalPaidTowardsCards)} variant="success" />}
          </div>
          {(toReceive > 0 || iOwe > 0) && (
            <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 border-t border-black/[0.06] dark:border-white/[0.06] pt-3 text-sm text-stone-600 dark:text-stone-300">
              {toReceive > 0 && <Link href="/people" className="hover:underline">Te devem <span className="font-medium tabular-nums text-ink dark:text-stone-50">{formatCurrency(toReceive)}</span> este mês →</Link>}
              {iOwe > 0 && <Link href="/people" className="hover:underline">Você deve <span className="font-medium tabular-nums text-ink dark:text-stone-50">{formatCurrency(iOwe)}</span> este mês →</Link>}
            </div>
          )}
        </Card>
      </div>

      {/* Duas colunas no computador, sem buracos; no celular, uma embaixo da outra na ordem abaixo. */}
      <TwoColumns
        left={bills.length > 0 ? [[1, accountCard], [3, upcomingCard], [5, categoriesCard]] : [[1, accountCard], [3, goalsCard], [5, calendarCard]]}
        right={bills.length > 0 ? [[2, cardsCard], [4, goalsCard], [6, calendarCard]] : [[2, upcomingCard], [4, categoriesCard]]}
      />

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

const ORDER = ['', 'order-1', 'order-2', 'order-3', 'order-4', 'order-5', 'order-6']

function TwoColumns({ left, right }: { left: [number, React.ReactNode][]; right: [number, React.ReactNode][] }) {
  const column = (items: [number, React.ReactNode][]) => (
    <div className="contents lg:flex lg:flex-col lg:gap-4">
      {items.filter(([, card]) => card).map(([order, card]) => <div key={order} className={`${ORDER[order]} lg:order-none`}>{card}</div>)}
    </div>
  )
  return <div className="flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:items-start">{column(left)}{column(right)}</div>
}

/** Olhando outro mês, o que importa é como ele fechou (ou vai fechar). */
function MonthBalanceHero({ balance, accumulated, billFunding }: { balance: string; accumulated: string; billFunding: string }) {
  return (
    <div className="relative isolate overflow-hidden rounded-2xl p-5 sm:p-6 bg-ink text-white shadow-soft-lg ring-1 ring-white/[0.06]">
      <div aria-hidden="true" className="pointer-events-none absolute -top-24 -right-16 -z-10 h-64 w-64 rounded-full bg-primary-400/25 blur-3xl" />
      <img src="/brand/coins-white.png" alt="" aria-hidden="true" className="pointer-events-none absolute -right-4 -bottom-6 -z-10 h-32 w-32 rotate-12 opacity-[0.14]" />
      <p className="font-mono text-[10.5px] font-medium uppercase tracking-[0.12em] text-white/60">Saldo do mês</p>
      <p className={`mt-3 figure text-[2.7rem] leading-none ${Number(balance) < 0 ? 'text-rose-400' : 'text-primary-400'}`}>{formatCurrency(balance)}</p>
      <p className="mt-2.5 text-xs text-white/50">Receitas − gastos do mês (o que falta da fatura já sai daqui)</p>
      {Number(billFunding) > 0 && <p className="mt-1 text-xs text-white/50"><span className="figure text-white/80">{formatCurrency(billFunding)}</span> entrou só para pagar fatura</p>}
      <div className="mt-6 rounded-xl bg-white/[0.06] ring-1 ring-white/[0.08] px-3.5 py-2.5 flex items-center justify-between text-sm backdrop-blur">
        <span className="text-white/70">Saldo acumulado</span>
        <span className={`figure ${Number(accumulated) >= 0 ? 'text-white' : 'text-rose-300'}`}>{formatCurrency(accumulated)}</span>
      </div>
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
