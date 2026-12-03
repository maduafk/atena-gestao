'use client'

import { useEffect, useRef, useState } from 'react'
import Card from '@/components/ui/Card'
import Button from '@/components/ui/Button'
import { createTelegramLink, getTelegramStatus, setTelegramReminders, TelegramStatus, unlinkTelegram } from '@/lib/actions/telegram'

/** Configurações → ligar a conta ao Agiogato, o bot do Telegram. */
export default function TelegramConnect() {
  const [status, setStatus] = useState<TelegramStatus | null>(null)
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const poll = useRef<ReturnType<typeof setInterval> | null>(null)

  const refresh = async () => {
    const next = await getTelegramStatus()
    setStatus(next)
    if (next.linked) {
      setLink(null)
      if (poll.current) clearInterval(poll.current)
      poll.current = null
    }
    return next
  }

  useEffect(() => {
    refresh().catch(() => setError('Não foi possível carregar'))
    return () => { if (poll.current) clearInterval(poll.current) }
  }, [])

  const connect = async () => {
    setBusy(true)
    setError(null)
    try {
      const created = await createTelegramLink()
      setLink(created)
      window.open(created.url, '_blank', 'noopener,noreferrer')
      // Fica olhando até o bot avisar que ligou (ou o link vencer).
      if (poll.current) clearInterval(poll.current)
      poll.current = setInterval(() => {
        if (Date.now() > new Date(created.expiresAt).getTime()) {
          if (poll.current) clearInterval(poll.current)
          poll.current = null
          setLink(null)
          return
        }
        refresh().catch(() => undefined)
      }, 3000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível gerar o link')
    } finally {
      setBusy(false)
    }
  }

  const disconnect = async () => {
    setBusy(true)
    setError(null)
    try {
      await unlinkTelegram()
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível desligar')
    } finally {
      setBusy(false)
    }
  }

  const toggleReminders = async () => {
    if (!status) return
    setBusy(true)
    try {
      await setTelegramReminders(!status.reminders)
      setStatus({ ...status, reminders: !status.reminders })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title="Telegram" subtitle="Anote gastos mandando mensagem para o Agiogato, o bot do Cash.exe" className="mt-6">
      {!status ? (
        <div className="h-20 rounded-lg bg-gray-50 dark:bg-neutral-900 animate-pulse" />
      ) : status.linked ? (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 p-4 bg-gray-50 dark:bg-neutral-900 rounded-lg">
            <div>
              <h3 className="font-medium text-stone-800 dark:text-white">
                Ligado{status.telegramName ? ` ao Telegram de ${status.telegramName}` : ''} ✅
              </h3>
              <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">
                Mande para <a className="font-semibold text-primary-700 dark:text-primary-400 hover:underline" href={`https://t.me/${status.botUsername}`} target="_blank" rel="noopener noreferrer">@{status.botUsername}</a> coisas como
                {' '}<i>“comprei um tênis de 300 em 3x no nubank”</i> ou <i>“entrou 1500 na conta”</i>. Ele mostra antes de salvar.
              </p>
            </div>
            <Button variant="secondary" onClick={disconnect} loading={busy} className="self-start sm:self-auto shrink-0">Desligar</Button>
          </div>
          <div className="flex items-center justify-between gap-4 p-4 bg-gray-50 dark:bg-neutral-900 rounded-lg">
            <div>
              <h3 className="font-medium text-stone-800 dark:text-white">Lembretes de manhã</h3>
              <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">Fatura vencendo, dia de cobrar quem te deve e, se alguém ligou sua conta, dia de pagar.</p>
            </div>
            <button
              onClick={toggleReminders}
              disabled={busy}
              aria-label="Lembretes de manhã"
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${status.reminders ? 'bg-primary-600' : 'bg-stone-300 dark:bg-neutral-600'} ${busy ? 'opacity-50' : ''}`}
            >
              <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${status.reminders ? 'translate-x-6' : 'translate-x-1'}`} />
            </button>
          </div>
        </div>
      ) : (
        <div className="p-4 bg-gray-50 dark:bg-neutral-900 rounded-lg space-y-3">
          <p className="text-sm text-stone-600 dark:text-stone-300">
            Ligue uma vez e depois é só mandar mensagem: <i>“gastei 45,90 no ifood no débito”</i>, <i>“comprei uma geladeira de 2500 em 10x”</i>, <i>“entrou 1500 na conta”</i>.
            Ele também avisa de fatura vencendo e de dia de cobrar.
          </p>
          {link ? (
            <div className="rounded-lg border border-primary-200 dark:border-primary-900/50 bg-white dark:bg-neutral-950 p-3 text-sm text-stone-700 dark:text-stone-200 space-y-2">
              <p>1. No Telegram, toque em <b>Começar</b> (ou <b>Iniciar</b>) na conversa com o Agiogato.</p>
              <p>2. Volte aqui: esta tela atualiza sozinha quando ligar.</p>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Não abriu? <a className="font-semibold text-primary-700 dark:text-primary-400 hover:underline" href={link.url} target="_blank" rel="noopener noreferrer">Abrir o Telegram</a>. O link vale por 15 minutos e uma vez só: não mande para ninguém.
              </p>
            </div>
          ) : null}
          <Button onClick={connect} loading={busy}>{link ? 'Gerar outro link' : 'Ligar ao Telegram'}</Button>
        </div>
      )}
      {error && <p className="mt-3 text-sm text-rose-600 dark:text-rose-400">{error}</p>}
    </Card>
  )
}
