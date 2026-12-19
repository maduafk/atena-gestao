import Navbar from '@/components/Navbar'
import PageHeader from '@/components/PageHeader'
import SectionTabs from '@/components/SectionTabs'
import GoalsView from '@/components/GoalsView'
import { getSession } from '@/lib/auth'
import { getGoals } from '@/lib/actions/goals'
import { getDayPlan } from '@/lib/actions/plan'
import { GOAL_EMOJIS } from '@/lib/goals-data'

export const dynamic = 'force-dynamic'

export default async function GoalsPage() {
  const session = await getSession()
  const [goals, plan] = await Promise.all([getGoals(), getDayPlan()])
  return (
    <div className="min-h-screen">
      <Navbar isAdmin={session?.isAdmin} />
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
        <SectionTabs section="account" current="/account/goals" />
        <PageHeader title="Cofrinhos" subtitle="Separe dinheiro para o que você quer. Ele continua no saldo, mas não entra no que dá para gastar." />
        <GoalsView goals={goals} emojis={GOAL_EMOJIS} free={plan.free} />
      </main>
    </div>
  )
}
