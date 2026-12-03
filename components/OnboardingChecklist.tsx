'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import type { OnboardingStatus } from '@/lib/actions/onboarding'

const STORAGE_KEY = 'atena-onboarding-hidden'

export default function OnboardingChecklist({ status }: { status: OnboardingStatus }) {
  const [hidden, setHidden] = useState(true)

  useEffect(() => {
    setHidden(localStorage.getItem(STORAGE_KEY) === '1')
  }, [])

  const steps = [
    { done: status.hasCard, href: '/cards', title: 'Cadastre seus cartões', text: 'Com o dia de fechamento e vencimento de cada um.' },
    { done: status.importedBill, href: '/import', title: 'Importe a fatura de cada cartão', text: 'O CSV do app do banco. Compras parceladas já ficam lançadas nos próximos meses.' },
    { done: status.importedAccount, href: '/import', title: 'Importe o extrato da conta', text: 'Saídas viram débito e entradas viram receita.' },
    { done: status.hasSubscription, href: '/subscriptions', title: 'Cadastre suas assinaturas', text: 'Netflix, Spotify, academia… entram sozinhas todo mês.' },
  ]
  const done = steps.filter(step => step.done).length

  if (hidden || done === steps.length) return null

  return (
    <section className="panel p-5" aria-label="Primeiros passos">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="eyebrow">Primeiros passos · {done}/{steps.length}</p>
          <p className="mt-0.5 font-display text-xl font-bold text-ink dark:text-stone-50">Comece com tudo anotado</p>
          <p className="text-sm text-stone-600 dark:text-stone-300">Em vez de digitar compra por compra, traga os arquivos do banco.</p>
        </div>
        <button
          type="button"
          onClick={() => { localStorage.setItem(STORAGE_KEY, '1'); setHidden(true) }}
          className="text-xs font-medium text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 whitespace-nowrap"
        >
          Esconder
        </button>
      </div>
      <ol className="mt-4 grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
        {steps.map((step, index) => (
          <li key={step.title}>
            <Link
              href={step.href}
              className={`flex h-full gap-3 rounded-xl border-2 p-3 ${step.done ? 'border-transparent bg-paper dark:bg-neutral-950/50 opacity-70' : 'border-ink dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:bg-primary-50 dark:hover:bg-neutral-800 hover-lift'}`}
            >
              <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-2 border-ink dark:border-neutral-950 font-display text-sm font-bold ${step.done ? 'bg-ink text-primary-400' : 'bg-primary-400 text-ink'}`}>
                {step.done ? '✓' : index + 1}
              </span>
              <span>
                <span className={`block text-sm font-medium ${step.done ? 'line-through text-stone-500' : 'text-stone-900 dark:text-stone-100'}`}>{step.title}</span>
                <span className="block text-xs text-stone-500 dark:text-stone-400">{step.text}</span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  )
}
