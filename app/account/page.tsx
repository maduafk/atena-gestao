import { Suspense } from 'react'
import Navbar from '@/components/Navbar'
import PageHeader from '@/components/PageHeader'
import MonthSelector from '@/components/MonthSelector'
import AccountView, { AccountTab } from '@/components/AccountView'
import { getSession } from '@/lib/auth'
import { formatStatementMonth } from '@/lib/utils'

export const dynamic = 'force-dynamic'

const TABS: AccountTab[] = ['tudo', 'entradas', 'saidas']

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ month?: string; tab?: string }> }) {
  const params = await searchParams
  const session = await getSession()
  const month = params.month && /^\d{4}-\d{2}$/.test(params.month) ? params.month : formatStatementMonth(new Date())
  const tab = TABS.includes(params.tab as AccountTab) ? (params.tab as AccountTab) : 'tudo'

  return (
    <div className="min-h-screen">
      <Navbar isAdmin={session?.isAdmin} />
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
        <PageHeader
          title="Conta"
          subtitle="O que entrou e o que saiu da sua conta no mês: receitas e gastos no débito (Pix, boleto, cartão de débito)."
          actions={
            <Suspense fallback={<div className="h-11 w-56 rounded-2xl bg-stone-200 dark:bg-neutral-800 animate-pulse" />}>
              <MonthSelector currentMonth={month} />
            </Suspense>
          }
        />
        <AccountView key={month} month={month} initialTab={tab} />
      </main>
    </div>
  )
}
