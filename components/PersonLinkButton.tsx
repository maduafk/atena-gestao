'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Modal from '@/components/ui/Modal'
import Button from '@/components/ui/Button'
import Input from '@/components/ui/Input'
import { OwnerLink, invitePersonLink, removePersonLink } from '@/lib/actions/links'

const STATUS_LABEL: Record<OwnerLink['status'], { text: string; tone: string }> = {
  pending: { text: 'Convite enviado', tone: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300' },
  accepted: { text: 'Conta ligada', tone: 'bg-primary-400/20 text-primary-800 dark:text-primary-300' },
  declined: { text: 'Recusou a ligação', tone: 'bg-stone-200 text-stone-600 dark:bg-neutral-800 dark:text-stone-400' },
}

/** Etiqueta com a situação da ligação, para mostrar embaixo do nome. */
export function PersonLinkBadge({ link }: { link?: OwnerLink }) {
  if (!link) return null
  const status = STATUS_LABEL[link.status]
  return <span className={`chip ${status.tone}`}>{status.text}</span>
}

/** Botão no card da pessoa: liga a uma conta Cash.exe (a pessoa aceita ou recusa na conta dela). */
export default function PersonLinkButton({ personName, link, lastOwnerName }: { personName: string; link?: OwnerLink; lastOwnerName: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setSaving(true)
    setError(null)
    try {
      await invitePersonLink({ personName, email: String(form.get('email') || ''), ownerName: String(form.get('ownerName') || '') })
      setOpen(false)
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível enviar')
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    setSaving(true)
    setError(null)
    try {
      await removePersonLink({ personName })
      setOpen(false)
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível desligar')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => { setError(null); setOpen(true) }}
        className={`p-2 rounded-lg hover:bg-black/[0.05] dark:hover:bg-white/[0.06] ${link?.status === 'accepted' ? 'text-primary-600 dark:text-primary-400' : 'text-stone-400 hover:text-ink dark:hover:text-white'}`}
        title="Ligar a uma conta Cash.exe"
        aria-label={`Ligar ${personName} a uma conta Cash.exe`}
      >
        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" /></svg>
      </button>

      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        title={`Ligar ${personName} a uma conta Cash.exe`}
        footer={
          <>
            {link && (
              <Button variant="ghost" className="mr-auto" disabled={saving} onClick={remove}>
                {link.status === 'pending' ? 'Cancelar convite' : 'Desligar'}
              </Button>
            )}
            <Button variant="secondary" onClick={() => setOpen(false)}>Fechar</Button>
            <Button type="submit" form="person-link-form" loading={saving}>
              {link ? 'Enviar de novo' : 'Enviar convite'}
            </Button>
          </>
        }
      >
        <form id="person-link-form" onSubmit={submit} className="space-y-4">
          <p className="text-sm text-stone-600 dark:text-stone-300">
            Se {personName} tem conta no Cash.exe, o convite aparece na conta para <strong>aceitar ou recusar</strong>. Aceitando,
            a tela inicial mostra quanto te deve, o que tem no mês e o plano de pagamento. É <strong>só para ver</strong>: os pagamentos
            continuam sendo lançados por você, e seus cartões, gastos e outras pessoas não aparecem.
          </p>
          {link && (
            <p className="text-sm">
              Situação: <PersonLinkBadge link={link} /> <span className="text-stone-500 dark:text-stone-400">({link.email})</span>
            </p>
          )}
          <Input id="link-email" name="email" type="email" label={`E-mail que ${personName} usa para entrar no Cash.exe`} defaultValue={link?.email ?? ''} required />
          <Input id="link-owner" name="ownerName" label="Seu nome (como vai aparecer lá)" placeholder="Ex: Madu" defaultValue={link?.ownerName || lastOwnerName} required />
          {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
        </form>
      </Modal>
    </>
  )
}
