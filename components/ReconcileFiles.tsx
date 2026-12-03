'use client'

import { useState } from 'react'
import Button from '@/components/ui/Button'
import BillReconcile from '@/components/BillReconcile'

interface CardOption {
  id: string
  name: string
  closingDay: number
}

/** Conferir com o arquivo do banco: opcional, um ou mais cartões, cada um com o seu arquivo. */
export default function ReconcileFiles({ cards, month }: { cards: CardOption[]; month: string }) {
  const [panels, setPanels] = useState<{ key: number; cardId: string }[]>([])
  const [nextKey, setNextKey] = useState(1)

  const add = () => {
    const used = new Set(panels.map(panel => panel.cardId))
    const card = cards.find(item => !used.has(item.id)) || cards[0]
    if (!card) return
    setPanels(current => [...current, { key: nextKey, cardId: card.id }])
    setNextKey(key => key + 1)
  }

  return (
    <section className="space-y-4" aria-label="Conferir com o arquivo do banco">
      <div className="panel p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="eyebrow">Opcional</p>
          <p className="mt-0.5 font-display text-lg font-semibold tracking-[-0.01em] text-ink dark:text-stone-50">Conferir com o arquivo do banco</p>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            Mande o CSV ou OFX da fatura de um ou mais cartões: você vê se bate com o que está lançado, liga os empréstimos às linhas e marca compras de outras pessoas.
          </p>
        </div>
        <Button variant="secondary" onClick={add} disabled={cards.length === 0} className="shrink-0">
          {panels.length === 0 ? 'Usar arquivo da fatura' : 'Adicionar outro cartão'}
        </Button>
      </div>

      {panels.map(panel => (
        <BillReconcile
          key={panel.key}
          cards={cards}
          initialMonth={month}
          initialCardId={panel.cardId}
          onRemove={() => setPanels(current => current.filter(item => item.key !== panel.key))}
        />
      ))}
    </section>
  )
}
