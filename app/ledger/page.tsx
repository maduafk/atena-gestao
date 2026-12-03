import { Suspense } from 'react'
import Navbar from '@/components/Navbar'
import PageHeader from '@/components/PageHeader'
import SectionTabs from '@/components/SectionTabs'
import MonthSelector from '@/components/MonthSelector'
import LedgerView from '@/components/LedgerView'
import { getLedger } from '@/lib/actions/ledger'
import { getRecommendedStatementMonth } from '@/lib/actions/dashboard'
import { syncSubscriptions } from '@/lib/actions/subscriptions'
import { getSession } from '@/lib/auth'
import { addMonths, formatStatementMonth, parseStatementMonth } from '@/lib/utils'

export const dynamic = 'force-dynamic'

interface LedgerPageProps {
  searchParams: Promise<{ month?: string; period?: string; loans?: string }>
}

const PERIODS = [1, 3, 6, 12]

export default async function LedgerPage({ searchParams }: LedgerPageProps) {
  const params = await searchParams
  const session = await getSession()
  const month = params.month && /^\d{4}-\d{2}$/.test(params.month) ? params.month : await getRecommendedStatementMonth()
  const period = PERIODS.includes(Number(params.period)) ? Number(params.period) : 1
  const includeLoans = params.loans === '1'
  const from = formatStatementMonth(addMonths(parseStatementMonth(month), -(period - 1)))

  await syncSubscriptions()
  const ledger = await getLedger({ from, to: month })

  return (
    <div className="min-h-screen">
      <Navbar isAdmin={session?.isAdmin} />
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
        <SectionTabs section="reports" current="/ledger" month={month} />
        <PageHeader
          title="Planilha"
          subtitle="Todos os lançamentos em linhas e colunas: cartão, débito e receitas. Filtre, agrupe, mude a categoria e baixe em Excel."
          actions={
            <Suspense fallback={<div className="h-11 w-56 rounded-2xl bg-stone-200 dark:bg-neutral-800 animate-pulse" />}>
              <MonthSelector currentMonth={month} />
            </Suspense>
          }
        />
        <LedgerView key={`${from}-${month}-${includeLoans}`} ledger={ledger} month={month} period={period} includeLoans={includeLoans} />
      </main>
    </div>
  )
}
