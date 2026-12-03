import { Suspense } from 'react'
import Navbar from '@/components/Navbar'
import PageHeader from '@/components/PageHeader'
import SectionTabs from '@/components/SectionTabs'
import MonthSelector from '@/components/MonthSelector'
import AnalyticsView from '@/components/AnalyticsView'
import { getSpendingAnalysis } from '@/lib/actions/analytics'
import { getRecommendedStatementMonth } from '@/lib/actions/dashboard'
import { getSession } from '@/lib/auth'
import { addMonths, formatStatementMonth, parseStatementMonth } from '@/lib/utils'

export const dynamic = 'force-dynamic'

interface AnalyticsPageProps {
  searchParams: Promise<{ month?: string; period?: string; loans?: string }>
}

const PERIODS = [1, 3, 6, 12]

export default async function AnalyticsPage({ searchParams }: AnalyticsPageProps) {
  const params = await searchParams
  const session = await getSession()
  const month = params.month && /^\d{4}-\d{2}$/.test(params.month) ? params.month : await getRecommendedStatementMonth()
  const period = PERIODS.includes(Number(params.period)) ? Number(params.period) : 3
  const includeLoans = params.loans === '1'
  const from = formatStatementMonth(addMonths(parseStatementMonth(month), -(period - 1)))

  const analysis = await getSpendingAnalysis({ from, to: month, includeLoans })

  return (
    <div className="min-h-screen">
      <Navbar isAdmin={session?.isAdmin} />
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
        <SectionTabs section="reports" current="/analytics" month={month} />
        <PageHeader
          title="Análises"
          subtitle="Com o que você mais gasta, onde e como isso muda mês a mês. Cartão conta pelo mês da fatura."
          actions={
            <Suspense fallback={<div className="h-11 w-56 rounded-2xl bg-stone-200 dark:bg-neutral-800 animate-pulse" />}>
              <MonthSelector currentMonth={month} />
            </Suspense>
          }
        />
        <AnalyticsView analysis={analysis} month={month} period={period} includeLoans={includeLoans} />
      </main>
    </div>
  )
}
