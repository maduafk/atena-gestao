'use client'

import { ReactNode, useState } from 'react'
import Modal from '@/components/ui/Modal'
import Button from '@/components/ui/Button'
import Input from '@/components/ui/Input'
import { CardData, createCard, updateCard } from '@/lib/actions/cards'
import { CARD_DESIGNS } from '@/lib/card-designs'
import { CARD_KINDS, CardKind, toCardKind } from '@/lib/card-kind'

const DAYS = Array.from({ length: 28 }, (_, i) => i + 1)

export interface SavedCard {
  id: string
  name: string
  closingDay: number
  dueDay: number
  color: string
  design: number | null
}

interface CardFormModalProps {
  isOpen: boolean
  onClose: () => void
  onSaved: (card: SavedCard) => void
  card?: CardData | null // editar; vazio = novo
  takenDesigns?: { design: number; name: string }[] // modelos já usados em outros cartões
  defaultName?: string
  defaultDesign?: number
  intro?: ReactNode
  creditOnly?: boolean // vindo da fatura: o cartão precisa ter crédito
}

/** Cadastro e edição de cartão (página de cartões e importação de fatura). */
export default function CardFormModal({ isOpen, onClose, onSaved, card, takenDesigns = [], defaultName, defaultDesign, intro, creditOnly = false }: CardFormModalProps) {
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [chosenKind, setChosenKind] = useState<CardKind | null>(null)
  const kind: CardKind = chosenKind ?? card?.kind ?? 'credit'

  const close = () => {
    setError(null)
    setChosenKind(null)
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
      design: Number(form.get('design')) || null,
      kind: creditOnly ? ('credit' as const) : toCardKind(String(form.get('kind'))),
    }
    try {
      if (card) {
        const result = await updateCard(card.id, data)
        if (result.error) { setError(result.error); return }
        const chosen = CARD_DESIGNS.find(item => item.id === data.design)
        onSaved({ id: card.id, name: data.name, closingDay: data.closingDay, dueDay: data.dueDay, color: chosen?.color || card.color, design: chosen?.id ?? card.design })
      } else {
        const { card: created, error: problem } = await createCard(data)
        if (!created) { setError(problem || 'Erro ao salvar cartão'); return }
        onSaved({ id: created.id, name: created.name, closingDay: created.closingDay, dueDay: created.dueDay, color: created.color, design: created.design })
      }
      setChosenKind(null)
    } catch {
      setError('Não foi possível salvar o cartão. Tente de novo.')
    } finally {
      setSaving(false)
    }
  }

  // Modelos livres: os que não estão em outro cartão. Já vem marcado o do cartão, o sugerido ou o primeiro livre.
  const taken = new Map(takenDesigns.filter(item => item.design !== card?.design).map(item => [item.design, item.name]))
  const free = CARD_DESIGNS.filter(item => !taken.has(item.id))
  const selected = card?.design ?? (defaultDesign && !taken.has(defaultDesign) ? defaultDesign : free[0]?.id)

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
        {!creditOnly && (
          <fieldset>
            <legend className="block text-sm font-medium text-stone-600 dark:text-stone-300 mb-2">Você usa no</legend>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-black/[0.04] dark:bg-white/[0.05] p-1">
              {CARD_KINDS.map(option => (
                <label key={option.value} className="cursor-pointer">
                  <input type="radio" name="kind" value={option.value} checked={kind === option.value} onChange={() => setChosenKind(option.value)} className="peer sr-only" />
                  <span className="block rounded-lg px-3 py-1.5 text-center text-sm font-medium text-stone-500 dark:text-stone-400 peer-checked:bg-white peer-checked:text-ink peer-checked:shadow-sm dark:peer-checked:bg-neutral-800 dark:peer-checked:text-stone-50 peer-focus-visible:ring-2 peer-focus-visible:ring-primary-400">{option.label}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {kind !== 'debit' && <>
        <Input id="card-limit" name="creditLimit" type="number" step="0.01" min="0" label="Limite de crédito" placeholder="0.00" defaultValue={card && card.kind !== 'debit' ? card.creditLimit : ''} required />

        <div className="grid grid-cols-2 gap-4">
          <DaySelect id="card-closing" name="closingDay" label="Dia de fechamento" defaultValue={card?.closingDay || 1} />
          <DaySelect id="card-due" name="dueDay" label="Dia de vencimento" defaultValue={card?.dueDay || 10} />
        </div>
        <p className="-mt-2 text-xs text-stone-500 dark:text-stone-400">
          Está no app do banco, na fatura. O fechamento decide em qual fatura cada compra cai.
        </p>
        </>}

        <fieldset>
          <legend className="block text-sm font-medium text-stone-600 dark:text-stone-300 mb-2">Modelo do cartão</legend>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {CARD_DESIGNS.map(option => {
              const usedBy = taken.get(option.id)
              return (
                <label key={option.id} className={`relative block ${usedBy ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
                  <input
                    type="radio"
                    name="design"
                    value={option.id}
                    defaultChecked={selected === option.id}
                    disabled={Boolean(usedBy)}
                    required={free.length > 0}
                    className="sr-only peer"
                  />
                  <img
                    src={option.src}
                    alt={option.label}
                    width={1050}
                    height={600}
                    loading="lazy"
                    className={`block w-full aspect-[1050/600] object-cover rounded-xl ring-2 ring-transparent transition peer-checked:ring-primary-500 peer-checked:ring-offset-2 dark:ring-offset-neutral-900 peer-focus-visible:ring-primary-400 ${usedBy ? 'opacity-35 grayscale' : 'hover:scale-[1.03]'}`}
                  />
                  <span className="pointer-events-none absolute right-1.5 top-1.5 hidden h-5 w-5 items-center justify-center rounded-full bg-primary-500 text-[11px] font-bold text-white shadow peer-checked:flex" aria-hidden="true">✓</span>
                  {usedBy && (
                    <span className="absolute inset-x-1.5 bottom-1.5 truncate rounded-md bg-black/70 px-1.5 py-0.5 text-center text-[10.5px] font-medium text-white">
                      Em uso: {usedBy}
                    </span>
                  )}
                </label>
              )
            })}
          </div>
          <p className="mt-2 text-xs text-stone-500 dark:text-stone-400">Cada modelo vai em um cartão só.</p>
        </fieldset>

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
