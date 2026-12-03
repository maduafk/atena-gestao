import { Suspense } from 'react'
import Link from 'next/link'
import Navbar from '@/components/Navbar'
import MonthSelector from '@/components/MonthSelector'
import PageHeader from '@/components/PageHeader'
import PeopleBoard from '@/components/PeopleBoard'
import { getArchivedPeople, getPeopleOverview } from '@/lib/actions/people'
import { getRecommendedStatementMonth } from '@/lib/actions/dashboard'
import { getOwnerLinks } from '@/lib/actions/links'
import { getSession } from '@/lib/auth'

export const dynamic = 'force-dynamic'

interface PeoplePageProps {
  searchParams: Promise<{ month?: string }>
}

export default async function PeoplePage({ searchParams }: PeoplePageProps) {
  const params = await searchParams
  const session = await getSession()
  const month = params.month && /^\d{4}-\d{2}$/.test(params.month) ? params.month : await getRecommendedStatementMonth()
  const [people, archived, ownerLinks] = await Promise.all([getPeopleOverview(month), getArchivedPeople(), getOwnerLinks()])

  return (
    <div className="min-h-screen">
      <Navbar isAdmin={session?.isAdmin} />
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
        <PageHeader
          title="Cobranças"
          subtitle={<>Quem usou seu cartão ou te deve, quanto cobrar no mês e o plano semanal. <Link href="/receivables" className="text-primary-600 dark:text-primary-400 font-medium">Gerenciar a receber →</Link></>}
          actions={
            <Suspense fallback={<div className="h-11 w-56 rounded-2xl bg-stone-200 dark:bg-neutral-800 animate-pulse" />}>
              <MonthSelector currentMonth={month} />
            </Suspense>
          }
        />
        <PeopleBoard month={month} people={people} archived={archived} links={ownerLinks.links} lastOwnerName={ownerLinks.lastOwnerName} />
      </main>
    </div>
  )
}
