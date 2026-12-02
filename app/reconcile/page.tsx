import Navbar from '@/components/Navbar'
import PageHeader from '@/components/PageHeader'
import BillReconcile from '@/components/BillReconcile'
import { getCards } from '@/lib/actions/cards'
import { getSession } from '@/lib/auth'

export const dynamic = 'force-dynamic'

export default async function ReconcilePage() {
  const session = await getSession()
  const cards = await getCards()

  return (
    <div className="min-h-screen">
      <Navbar isAdmin={session?.isAdmin} />
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
        <PageHeader
          title="Conferir fatura"
          subtitle="Mande o CSV da fatura: você vê o total, tira os empréstimos e descobre quanto dela é gasto seu."
        />
        <BillReconcile cards={cards.map(card => ({ id: card.id, name: card.name, closingDay: card.closingDay }))} />
      </main>
    </div>
  )
}
