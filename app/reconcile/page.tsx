import { Suspense } from 'react'
import Navbar from '@/components/Navbar'
import PageHeader from '@/components/PageHeader'
import SectionTabs from '@/components/SectionTabs'
import MonthSelector from '@/components/MonthSelector'
import MonthBillsOverview from '@/components/MonthBillsOverview'
import ReconcileFiles from '@/components/ReconcileFiles'
import { getCreditCards } from '@/lib/actions/cards'
import { getMonthBills } from '@/lib/actions/reconcile'
import { getRecommendedStatementMonth } from '@/lib/actions/dashboard'
import { getSession } from '@/lib/auth'

export const dynamic = 'force-dynamic'

export default async function ReconcilePage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const params = await searchParams
  const session = await getSession()
  const month = params.month && /^\d{4}-\d{2}$/.test(params.month) ? params.month : await getRecommendedStatementMonth()
  const [cards, bills] = await Promise.all([getCreditCards(), getMonthBills(month)])

  return (
    <div className="min-h-screen">
      <Navbar isAdmin={session?.isAdmin} />
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <SectionTabs section="files" current="/reconcile" month={month} />
        <PageHeader
          title="Conferir fatura"
          subtitle="A fatura do mês de todos os cartões somados: quanto é de outras pessoas, quanto é seu e quanto falta pagar."
          actions={
            <Suspense fallback={<div className="h-11 w-56 rounded-2xl bg-stone-200 dark:bg-neutral-800 animate-pulse" />}>
              <MonthSelector currentMonth={month} />
            </Suspense>
          }
        />
        <MonthBillsOverview bills={bills} />
        <ReconcileFiles key={month} month={month} cards={cards.map(card => ({ id: card.id, name: card.name, closingDay: card.closingDay }))} />
      </main>
    </div>
  )
}
