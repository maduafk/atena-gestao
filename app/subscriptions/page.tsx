import Navbar from '@/components/Navbar'
import PageHeader from '@/components/PageHeader'
import SubscriptionsView from '@/components/SubscriptionsView'
import { getSubscriptions } from '@/lib/actions/subscriptions'
import { getCreditCards } from '@/lib/actions/cards'
import { getSession } from '@/lib/auth'

export const dynamic = 'force-dynamic'

export default async function SubscriptionsPage() {
  const session = await getSession()
  const [{ subscriptions, suggestions }, cards] = await Promise.all([getSubscriptions(), getCreditCards()])

  return (
    <div className="min-h-screen">
      <Navbar isAdmin={session?.isAdmin} />
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
        <PageHeader
          title="Assinaturas"
          subtitle="O que você assina, quanto custa e em qual cartão cai. A cobrança entra sozinha todo mês até você registrar o cancelamento."
        />
        <SubscriptionsView subscriptions={subscriptions} suggestions={suggestions} cards={cards.map(card => ({ id: card.id, name: card.name }))} />
      </main>
    </div>
  )
}
