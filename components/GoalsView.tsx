'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Card, { CardStat, EmptyState } from '@/components/ui/Card'
import Button from '@/components/ui/Button'
import Input from '@/components/ui/Input'
import Modal from '@/components/ui/Modal'
import ConfirmModal from '@/components/ui/ConfirmModal'
import { deleteGoal, deleteSavingsMove, moveSavings, saveGoal } from '@/lib/actions/goals'
import type { GoalView } from '@/lib/goals-data'
import { shortDay } from '@/lib/brazil-time'
import { formatCurrency } from '@/lib/utils'

type Dialog = { type: 'form'; goal: GoalView | null } | { type: 'move'; goal: GoalView; direction: 'in' | 'out' } | { type: 'delete'; goal: GoalView } | null

function fullDay(key: string) {
  return `${shortDay(key)}/${key.slice(0, 4)}`
}

export default function GoalsView({ goals, emojis, free }: { goals: GoalView[]; emojis: string[]; free: string }) {
  const router = useRouter()
  const [dialog, setDialog] = useState<Dialog>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const saved = goals.reduce((sum, goal) => sum + Number(goal.saved), 0)

  const open = (next: Dialog) => { setError(null); setDialog(next) }
  const run = async (action: () => Promise<{ error?: string }>) => {
    setBusy(true)
    setError(null)
    const result: { error?: string } = await action().catch(() => ({ error: 'Não foi possível salvar. Tente de novo.' }))
    setBusy(false)
    if (result.error) return setError(result.error)
    setDialog(null)
    router.refresh()
  }

  const submitGoal = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (dialog?.type !== 'form') return
    const data = new FormData(e.currentTarget)
    const text = (name: string) => String(data.get(name) || '').trim()
    const id = dialog.goal?.id || null
    run(() => saveGoal(id, { name: text('name'), emoji: text('emoji'), target: text('target'), deadline: text('deadline') }))
  }
  const submitMove = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (dialog?.type !== 'move') return
    const { goal, direction } = dialog
    const amount = String(new FormData(e.currentTarget).get('amount') || '')
    run(() => moveSavings(goal.id, direction, amount))
  }

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="grid grid-cols-2 gap-x-8">
            <CardStat label="Guardado" value={formatCurrency(saved)} variant="success" />
            <CardStat label="Livre na conta" value={formatCurrency(free)} variant={Number(free) < 0 ? 'danger' : 'default'} hint="fora cofrinhos e faturas" />
          </div>
          <Button onClick={() => open({ type: 'form', goal: null })}>+ Novo cofrinho</Button>
        </div>
      </Card>
      {error && !dialog && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}

      {goals.length === 0 ? (
        <Card>
          <EmptyState title="Nenhum cofrinho ainda" text="Viagem, celular novo, reserva de emergência… Separe um pouco e esse dinheiro sai do “dá para gastar hoje”." action={<Button onClick={() => open({ type: 'form', goal: null })}>Criar o primeiro</Button>} />
        </Card>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
          {goals.map(goal => {
            const done = goal.percent === 100
            return (
              <section key={goal.id} className="panel p-5" aria-label={`Cofrinho ${goal.name}`}>
                <div className="flex items-start gap-3">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary-400/15 text-2xl" aria-hidden="true">{goal.emoji}</span>
                  <div className="min-w-0 flex-1">
                    <p className="font-display font-semibold text-ink dark:text-stone-50 truncate">{goal.name}</p>
                    <p className="text-xs text-stone-500 dark:text-stone-400">{goal.deadline ? `até ${fullDay(goal.deadline)}` : goal.target ? 'sem data' : 'sem meta, só juntando'}</p>
                  </div>
                  <button type="button" onClick={() => open({ type: 'form', goal })} className="text-xs font-medium text-stone-500 hover:text-ink dark:hover:text-stone-100">Editar</button>
                </div>

                <p className="mt-4 figure text-2xl text-ink dark:text-stone-50">
                  {formatCurrency(goal.saved)}
                  {goal.target && <span className="ml-1.5 font-sans text-sm font-normal tracking-normal text-stone-500 dark:text-stone-400">de {formatCurrency(goal.target)}</span>}
                </p>
                {goal.percent !== null && (
                  <div className="mt-3 flex items-center gap-2.5">
                    <div className="h-2 flex-1 rounded-full bg-black/[0.06] dark:bg-white/[0.08] overflow-hidden" role="progressbar" aria-valuenow={goal.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Progresso da meta">
                      <div className="h-full rounded-full bg-primary-500 dark:bg-primary-400" style={{ width: `${goal.percent}%` }} />
                    </div>
                    <span className="text-xs font-medium tabular-nums text-stone-600 dark:text-stone-300">{goal.percent}%</span>
                  </div>
                )}
                {done
                  ? <p className="mt-2 text-sm font-medium text-ink dark:text-stone-100">🎉 Meta batida! O gato tá orgulhoso.</p>
                  : goal.perMonth
                    ? <p className="mt-2 text-xs text-stone-500 dark:text-stone-400">Guarde <span className="font-medium tabular-nums text-stone-800 dark:text-stone-200">{formatCurrency(goal.perMonth)}</span> por mês para chegar na data.</p>
                    : goal.target && <p className="mt-2 text-xs text-stone-500 dark:text-stone-400">Faltam {formatCurrency(Number(goal.target) - Number(goal.saved))}.</p>}

                <div className="mt-4 flex gap-2">
                  <Button size="sm" className="flex-1" onClick={() => open({ type: 'move', goal, direction: 'in' })}>Guardar</Button>
                  <Button size="sm" variant="secondary" className="flex-1" disabled={Number(goal.saved) <= 0} onClick={() => open({ type: 'move', goal, direction: 'out' })}>Tirar</Button>
                </div>

                {goal.moves.length > 0 && (
                  <details className="mt-3">
                    <summary className="cursor-pointer text-xs font-medium text-stone-500 dark:text-stone-400">Últimos movimentos</summary>
                    <ul className="mt-2 space-y-1.5">
                      {goal.moves.map(move => (
                        <li key={move.id} className="flex items-center justify-between gap-2 text-xs text-stone-600 dark:text-stone-300">
                          <span className="tabular-nums">{fullDay(move.date)}</span>
                          <span className="ml-auto tabular-nums">{Number(move.amount) > 0 ? 'guardou' : 'tirou'} {formatCurrency(Math.abs(Number(move.amount)))}</span>
                          <button type="button" disabled={busy} onClick={() => run(() => deleteSavingsMove(move.id))} className="text-stone-400 hover:text-rose-600" title="Apagar esse movimento" aria-label={`Apagar movimento de ${fullDay(move.date)}`}>✕</button>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </section>
            )
          })}
        </div>
      )}

      <Modal
        isOpen={dialog?.type === 'form'}
        onClose={() => setDialog(null)}
        title={dialog?.type === 'form' && dialog.goal ? 'Editar cofrinho' : 'Novo cofrinho'}
        footer={
          <>
            {dialog?.type === 'form' && dialog.goal && <Button variant="ghost" className="mr-auto !text-rose-600 dark:!text-rose-400" onClick={() => dialog.goal && open({ type: 'delete', goal: dialog.goal })}>Excluir</Button>}
            <Button variant="secondary" onClick={() => setDialog(null)}>Cancelar</Button>
            <Button type="submit" form="goal-form" loading={busy}>Salvar</Button>
          </>
        }
      >
        {dialog?.type === 'form' && (
          <form id="goal-form" onSubmit={submitGoal} className="space-y-4">
            <Input id="goal-name" name="name" label="Para quê?" placeholder="Ex: Viagem, PS5, reserva..." defaultValue={dialog.goal?.name || ''} maxLength={40} required />
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium text-stone-700 dark:text-stone-300">Carinha</legend>
              <div className="grid grid-cols-8 gap-1.5">
                {emojis.map(emoji => (
                  <label key={emoji} className="cursor-pointer">
                    <input type="radio" name="emoji" value={emoji} defaultChecked={(dialog.goal?.emoji || emojis[0]) === emoji} className="peer sr-only" />
                    <span className="flex h-10 items-center justify-center rounded-xl bg-black/[0.04] dark:bg-white/[0.05] text-xl ring-2 ring-transparent peer-checked:bg-primary-400/20 peer-checked:ring-primary-500 peer-focus-visible:ring-primary-400">{emoji}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="grid grid-cols-2 gap-3">
              <Input id="goal-target" name="target" type="number" step="0.01" min="0.01" label="Meta (opcional)" placeholder="0.00" defaultValue={dialog.goal?.target || ''} />
              <Input id="goal-deadline" name="deadline" type="date" label="Até (opcional)" defaultValue={dialog.goal?.deadline || ''} />
            </div>
            {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
          </form>
        )}
      </Modal>

      <Modal
        isOpen={dialog?.type === 'move'}
        onClose={() => setDialog(null)}
        title={dialog?.type === 'move' ? `${dialog.direction === 'in' ? 'Guardar em' : 'Tirar de'} ${dialog.goal.emoji} ${dialog.goal.name}` : ''}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialog(null)}>Cancelar</Button>
            <Button type="submit" form="move-form" loading={busy}>{dialog?.type === 'move' && dialog.direction === 'out' ? 'Tirar' : 'Guardar'}</Button>
          </>
        }
      >
        {dialog?.type === 'move' && (
          <form id="move-form" key={`${dialog.goal.id}-${dialog.direction}`} onSubmit={submitMove} className="space-y-3">
            <Input
              id="move-amount" name="amount" type="number" step="0.01" min="0.01" label="Valor" placeholder="0.00" autoFocus required
              defaultValue={dialog.direction === 'in' ? dialog.goal.perMonth || '' : ''}
              hint={dialog.direction === 'in' ? `Livre na conta: ${formatCurrency(free)}` : `No cofrinho: ${formatCurrency(dialog.goal.saved)}`}
            />
            <p className="text-xs text-stone-500 dark:text-stone-400">
              {dialog.direction === 'in' ? 'O dinheiro não some do saldo: só fica separado, fora do que dá para gastar.' : 'Volta para o que dá para gastar.'}
            </p>
            {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
          </form>
        )}
      </Modal>

      <ConfirmModal
        isOpen={dialog?.type === 'delete'}
        onClose={() => setDialog(null)}
        onConfirm={() => {
          if (dialog?.type !== 'delete') return
          const { id } = dialog.goal
          run(() => deleteGoal(id))
        }}
        title="Excluir cofrinho"
        message={dialog?.type === 'delete' ? `Excluir "${dialog.goal.name}"? Os ${formatCurrency(dialog.goal.saved)} guardados voltam para o que dá para gastar, e o histórico dele some.` : ''}
        confirmText="Excluir"
        loading={busy}
      />
    </div>
  )
}
