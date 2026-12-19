import { Suspense } from 'react'
import Navbar from '@/components/Navbar'
import PageHeader from '@/components/PageHeader'
import SectionTabs from '@/components/SectionTabs'
import MonthSelector from '@/components/MonthSelector'
import BudgetCard from '@/components/BudgetCard'
import LimitsView from '@/components/LimitsView'
import { getSession } from '@/lib/auth'
import { getMonthlyBudget } from '@/lib/actions/budget'
import { getCategoryLimits } from '@/lib/actions/limits'
import { brazilToday } from '@/lib/brazil-time'

export const dynamic = 'force-dynamic'

export default async function LimitsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const params = await searchParams
  const session = await getSession()
  const month = params.month && /^\d{4}-\d{2}$/.test(params.month) ? params.month : brazilToday().slice(0, 7)
  const [budget, items] = await Promise.all([getMonthlyBudget(month), getCategoryLimits(month)])
  const spent = items.reduce((sum, item) => sum + Number(item.spent), 0)
  return (
    <div className="min-h-screen">
      <Navbar isAdmin={session?.isAdmin} />
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
        <SectionTabs section="account" current="/account/limits" month={month} />
        <PageHeader
          title="Limites"
          subtitle="Quanto você quer gastar no mês, no total e em cada categoria."
          actions={
            <Suspense fallback={<div className="h-11 w-56 rounded-2xl bg-stone-200 dark:bg-neutral-800 animate-pulse" />}>
              <MonthSelector currentMonth={month} />
            </Suspense>
          }
        />
        <div className="grid lg:grid-cols-2 gap-4 items-start">
          <LimitsView items={items} />
          <BudgetCard key={month} month={month} budget={budget} spent={spent} />
        </div>
      </main>
    </div>
  )
}
