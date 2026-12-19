'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Navbar from '@/components/Navbar'
import Card from '@/components/ui/Card'
import Button from '@/components/ui/Button'
import ConfirmModal from '@/components/ui/ConfirmModal'
import CardFormModal from '@/components/CardFormModal'
import CardArt from '@/components/CardArt'
import PageHeader from '@/components/PageHeader'
import { MAX_CARDS } from '@/lib/card-designs'
import { CardData, getCards, deleteCard } from '@/lib/actions/cards'
import { formatCurrency } from '@/lib/utils'
import Link from 'next/link'
import { getCurrentSession } from '@/lib/actions/auth'

export default function CardsPage() {
  const router = useRouter()
  const [cards, setCards] = useState<CardData[]>([])
  const [loading, setLoading] = useState(true)
  const [isAdmin, setIsAdmin] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [editingCard, setEditingCard] = useState<CardData | null>(null)

  // Delete confirmation state
  const [deleteModalOpen, setDeleteModalOpen] = useState(false)
  const [cardToDelete, setCardToDelete] = useState<CardData | null>(null)
  const [deleting, setDeleting] = useState(false)

  const loadCards = async () => {
    try {
      const data = await getCards()
      setCards(data)
    } catch (error) {
      console.error('Error loading cards:', error)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadCards()
    getCurrentSession().then(session => setIsAdmin(session?.isAdmin ?? false))
    // Vindo do tutorial ou do início: já abre o cadastro.
    if (new URLSearchParams(window.location.search).get('novo') === '1') {
      setModalOpen(true)
      router.replace('/cards')
    }
  }, [])

  const handleOpenModal = (card?: CardData) => {
    setEditingCard(card || null)
    setModalOpen(true)
  }

  const handleCloseModal = () => {
    setModalOpen(false)
    setEditingCard(null)
  }

  const handleDelete = async (card: CardData) => {
    setCardToDelete(card)
    setDeleteModalOpen(true)
  }

  const confirmDelete = async () => {
    if (!cardToDelete) return
    setDeleting(true)
    try {
      await deleteCard(cardToDelete.id)
      setDeleteModalOpen(false)
      setCardToDelete(null)
      loadCards()
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Erro ao excluir cartão')
    } finally {
      setDeleting(false)
    }
  }

  const full = cards.length >= MAX_CARDS

  return (
    <div className="min-h-screen">
      <Navbar isAdmin={isAdmin} />
      <main className="max-w-7xl mx-auto px-4 py-6">
        <PageHeader
          title="Cartões"
          subtitle={`Crédito e débito. Um modelo para cada cartão: dá para ter até ${MAX_CARDS}. ${cards.length > 0 ? `Você tem ${cards.length}.` : ''}`}
          actions={
            <Button onClick={() => handleOpenModal()} disabled={loading || full} title={full ? `Você já tem ${MAX_CARDS} cartões, o máximo` : undefined}>
              <svg className="w-5 h-5 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 4v16m8-8H4" />
              </svg>
              Novo cartão
            </Button>
          }
        />

        {loading ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="bg-white dark:bg-neutral-900 rounded-2xl p-5 animate-pulse">
                <div className="h-6 bg-stone-200 dark:bg-neutral-800 rounded w-32 mb-4" />
                <div className="space-y-2">
                  <div className="h-4 bg-stone-200 dark:bg-neutral-800 rounded w-24" />
                  <div className="h-4 bg-stone-200 dark:bg-neutral-800 rounded w-20" />
                </div>
              </div>
            ))}
          </div>
        ) : cards.length === 0 ? (
          <Card>
            <div className="text-center py-12">
              <svg className="w-16 h-16 text-stone-300 dark:text-neutral-700 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
              </svg>
              <h3 className="text-lg font-medium text-stone-800 dark:text-stone-100 mb-2">Nenhum cartão cadastrado</h3>
              <p className="text-stone-500 dark:text-stone-400 mb-4">Crédito, débito ou os dois. No crédito ele cuida da fatura e das parcelas; no débito mostra quanto saiu com ele.</p>
              <Button onClick={() => handleOpenModal()}>Cadastrar cartão</Button>
            </div>
          </Card>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-5 gap-y-7">
            {cards.map((card) => (
              <div key={card.id}>
                <Link href={`/cards/${card.id}`} className="block hover-lift rounded-2xl" aria-label={`Abrir cartão ${card.name}`}>
                  <CardArt design={card.design} color={card.color} name={card.name} />
                </Link>
                <div className="mt-3 flex items-start justify-between gap-2 px-0.5">
                  <Link href={`/cards/${card.id}`} className="min-w-0">
                    <p className="font-display text-lg font-semibold text-ink dark:text-stone-50 truncate">{card.name}</p>
                    <p className="text-xs text-stone-500 dark:text-stone-400">
                      {card.kind === 'debit'
                        ? `Débito · ${formatCurrency(card.debitMonth || '0')} este mês`
                        : `Fecha dia ${card.closingDay} · vence dia ${card.dueDay} · limite ${formatCurrency(card.creditLimit)}`}
                    </p>
                    {card.kind === 'both' && <p className="text-xs text-stone-500 dark:text-stone-400">No débito: {formatCurrency(card.debitMonth || '0')} este mês</p>}
                  </Link>
                  <div className="flex shrink-0 gap-0.5">
                    <button
                      type="button"
                      onClick={() => handleOpenModal(card)}
                      className="p-2 rounded-lg text-stone-400 hover:text-ink hover:bg-black/[0.05] dark:hover:text-white dark:hover:bg-white/[0.06]"
                      title="Editar"
                      aria-label={`Editar ${card.name}`}
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" /></svg>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(card)}
                      className="p-2 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                      title="Excluir"
                      aria-label={`Excluir ${card.name}`}
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                    </button>
                  </div>
                </div>
                {!card.design && (
                  <button type="button" onClick={() => handleOpenModal(card)} className="mt-1 px-0.5 text-xs font-semibold text-primary-700 dark:text-primary-400 hover:underline">
                    Escolher o modelo deste cartão →
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        <CardFormModal
          isOpen={modalOpen}
          card={editingCard}
          takenDesigns={cards.filter(card => card.design && card.id !== editingCard?.id).map(card => ({ design: card.design!, name: card.name }))}
          onClose={handleCloseModal}
          onSaved={() => { handleCloseModal(); loadCards() }}
        />

        {/* Delete Confirmation Modal */}
        <ConfirmModal
          isOpen={deleteModalOpen}
          onClose={() => {
            setDeleteModalOpen(false)
            setCardToDelete(null)
          }}
          onConfirm={confirmDelete}
          title="Excluir Cartão"
          message={cardToDelete 
            ? `Tem certeza que deseja excluir o cartão "${cardToDelete.name}"?\n\n${cardToDelete.kind === 'debit' ? 'Os gastos no débito continuam na Conta, só ficam sem cartão.' : 'Todas as compras no crédito e pagamentos serão removidos permanentemente.'}`
            : ''
          }
          confirmText="Excluir"
          variant="danger"
          loading={deleting}
        />
      </main>
    </div>
  )
}
