'use client'

import { ReactNode, useState } from 'react'
import Modal from '@/components/ui/Modal'
import Button from '@/components/ui/Button'
import Input from '@/components/ui/Input'
import { CardData, createCard, updateCard } from '@/lib/actions/cards'

const CARD_COLORS = [
  { value: '#1a1a1a', label: 'Preto' },
  { value: '#3d8585', label: 'Verde Água' },
  { value: '#6366f1', label: 'Roxo' },
  { value: '#ec4899', label: 'Rosa' },
  { value: '#f59e0b', label: 'Laranja' },
  { value: '#10b981', label: 'Verde' },
  { value: '#3b82f6', label: 'Azul' },
  { value: '#ef4444', label: 'Vermelho' },
  { value: '#8b5cf6', label: 'Violeta' },
  { value: '#06b6d4', label: 'Ciano' },
]

const DAYS = Array.from({ length: 28 }, (_, i) => i + 1)

export interface SavedCard {
  id: string
  name: string
  closingDay: number
  dueDay: number
  color: string
}

interface CardFormModalProps {
  isOpen: boolean
  onClose: () => void
  onSaved: (card: SavedCard) => void
  card?: CardData | null // editar; vazio = novo
  defaultName?: string
  defaultColor?: string
  intro?: ReactNode
}

/** Cadastro e edição de cartão (página de cartões e importação de fatura). */
export default function CardFormModal({ isOpen, onClose, onSaved, card, defaultName, defaultColor, intro }: CardFormModalProps) {
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const close = () => {
    setError(null)
    onClose()
  }

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setError(null)
    setSaving(true)
    const form = new FormData(e.currentTarget)
    const data = {
      name: String(form.get('name') || '').trim(),
      creditLimit: String(form.get('creditLimit') || ''),
      closingDay: parseInt(String(form.get('closingDay'))),
      dueDay: parseInt(String(form.get('dueDay'))),
      color: String(form.get('color') || '#1a1a1a'),
    }
    try {
      if (card) {
        await updateCard(card.id, data)
        onSaved({ id: card.id, name: data.name, closingDay: data.closingDay, dueDay: data.dueDay, color: data.color })
      } else {
        const created = await createCard(data)
        onSaved({ id: created.id, name: created.name, closingDay: created.closingDay, dueDay: created.dueDay, color: created.color || data.color })
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar cartão')
    } finally {
      setSaving(false)
    }
  }

  const color = card?.color || defaultColor || '#1a1a1a'

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      title={card ? 'Editar cartão' : 'Novo cartão'}
      footer={
        <>
          <Button variant="secondary" onClick={close}>Cancelar</Button>
          <Button type="submit" form="card-form" loading={saving}>{card ? 'Salvar' : 'Criar cartão'}</Button>
        </>
      }
    >
      <form id="card-form" key={card?.id || defaultName || 'novo'} onSubmit={submit} className="space-y-5">
        {intro}
        <Input id="card-name" name="name" label="Nome do cartão" placeholder="Ex: Nubank, Inter, Itaú..." defaultValue={card?.name || defaultName || ''} required />
        <Input id="card-limit" name="creditLimit" type="number" step="0.01" min="0" label="Limite de crédito" placeholder="0.00" defaultValue={card?.creditLimit || ''} required />

        <div className="grid grid-cols-2 gap-4">
          <DaySelect id="card-closing" name="closingDay" label="Dia de fechamento" defaultValue={card?.closingDay || 1} />
          <DaySelect id="card-due" name="dueDay" label="Dia de vencimento" defaultValue={card?.dueDay || 10} />
        </div>
        <p className="-mt-2 text-xs text-stone-500 dark:text-stone-400">
          Está no app do banco, na fatura. O fechamento decide em qual fatura cada compra cai.
        </p>

        <div>
          <p className="block text-sm font-medium text-stone-600 dark:text-stone-300 mb-2">Cor do cartão</p>
          <div className="flex flex-wrap gap-2">
            {CARD_COLORS.map(option => (
              <label key={option.value} className="cursor-pointer">
                <input type="radio" name="color" value={option.value} defaultChecked={color === option.value} className="sr-only peer" />
                <div
                  className="w-8 h-8 rounded-lg ring-2 ring-transparent peer-checked:ring-primary-500 peer-checked:ring-offset-2 dark:ring-offset-neutral-900 transition-all hover:scale-110"
                  style={{ backgroundColor: option.value }}
                  title={option.label}
                />
              </label>
            ))}
          </div>
        </div>

        {error && (
          <div className="bg-rose-50 dark:bg-rose-900/20 text-rose-600 dark:text-rose-400 text-sm p-4 rounded-xl border border-rose-200 dark:border-rose-800/30">
            {error}
          </div>
        )}
      </form>
    </Modal>
  )
}

function DaySelect({ id, name, label, defaultValue }: { id: string; name: string; label: string; defaultValue: number }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-stone-600 dark:text-stone-300 mb-2">{label}</label>
      <select
        id={id}
        name={name}
        defaultValue={defaultValue}
        required
        className="block w-full rounded-xl border border-stone-200 dark:border-neutral-700 px-4 py-2.5 text-stone-800 dark:text-stone-100 bg-white dark:bg-neutral-800 focus:border-primary-400 focus:outline-none focus:ring-2 focus:ring-primary-400/20"
      >
        {DAYS.map(day => <option key={day} value={day}>{day}</option>)}
      </select>
    </div>
  )
}
