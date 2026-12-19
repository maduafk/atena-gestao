import Navbar from '@/components/Navbar'
import PageHeader from '@/components/PageHeader'
import SectionTabs from '@/components/SectionTabs'
import ImportWizard from '@/components/ImportWizard'
import { getCards } from '@/lib/actions/cards'
import { getSession } from '@/lib/auth'

export const dynamic = 'force-dynamic'

export default async function ImportPage() {
  const session = await getSession()
  const all = await getCards()
  const cards = all.filter(card => card.kind !== 'debit')

  return (
    <div className="min-h-screen">
      <Navbar isAdmin={session?.isAdmin} />
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
        <SectionTabs section="files" current="/import" />
        <PageHeader
          title="Importar extrato ou fatura"
          subtitle="Mande o arquivo que o banco gera (OFX ou CSV). Você confere tudo antes de salvar e o que já existe fica de fora."
        />
        <ImportWizard debitDesigns={all.filter(card => card.kind === 'debit' && card.design).map(card => ({ design: card.design!, name: card.name }))} cards={cards.map(card => ({ id: card.id, name: card.name, closingDay: card.closingDay, dueDay: card.dueDay, color: card.color, design: card.design }))} />
      </main>
    </div>
  )
}
