'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import type { OnboardingStatus } from '@/lib/actions/onboarding'
import { openTutorial } from '@/components/Tutorial'

const STORAGE_KEY = 'atena-onboarding-hidden'

export default function OnboardingChecklist({ status }: { status: OnboardingStatus }) {
  const [hidden, setHidden] = useState(true)

  useEffect(() => {
    setHidden(localStorage.getItem(STORAGE_KEY) === '1')
  }, [])

  // Quem só usa débito e Pix tem outro caminho: nada de fatura.
  const steps = !status.hasCard ? [
    { done: status.hasEntries, href: '/account', title: 'Anote seu saldo e seus gastos', text: 'Lance na mão ou mande para o bot do Telegram.' },
    { done: status.hasFixed, href: '/account#fixas', title: 'Cadastre o que é fixo', text: 'Salário, aluguel, internet… entram sozinhos todo mês.' },
    { done: status.importedAccount, href: '/import', title: 'Importe o extrato da conta', text: 'O arquivo do app do banco, com tudo de uma vez.' },
    { done: status.hasGoal, href: '/account/goals', title: 'Crie um cofrinho', text: 'Separe dinheiro para uma viagem, um presente, a reserva.' },
  ] : [
    { done: status.hasCard, href: '/cards?novo=1', title: 'Cadastre seus cartões', text: 'Com o dia de fechamento e vencimento de cada um.' },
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
          <p className="mt-0.5 font-display text-xl font-semibold tracking-[-0.02em] text-ink dark:text-stone-50">Comece com tudo anotado</p>
          <p className="text-sm text-stone-600 dark:text-stone-300">Em vez de digitar compra por compra, traga os arquivos do banco.</p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button type="button" onClick={openTutorial} className="text-xs font-semibold text-primary-700 dark:text-primary-400 hover:underline whitespace-nowrap">
            Ver o tutorial
          </button>
          <button
            type="button"
            onClick={() => { localStorage.setItem(STORAGE_KEY, '1'); setHidden(true) }}
            className="text-xs font-medium text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 whitespace-nowrap"
          >
            Esconder
          </button>
        </div>
      </div>
      <ol className="mt-4 grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
        {steps.map((step, index) => (
          <li key={step.title}>
            <Link
              href={step.href}
              className={`flex h-full gap-3 rounded-xl border p-3 ${step.done ? 'border-transparent bg-black/[0.03] dark:bg-white/[0.02] opacity-70' : 'border-black/[0.07] dark:border-white/[0.07] bg-white dark:bg-white/[0.03] hover:border-black/[0.14] dark:hover:border-white/[0.14] hover-lift'}`}
            >
              <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-display text-sm font-semibold ${step.done ? 'bg-ink text-primary-400 dark:bg-white/10' : 'bg-primary-400 text-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.4)]'}`}>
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
      {!status.hasCard && (
        <p className="mt-3 text-sm text-stone-500 dark:text-stone-400">
          Usa cartão de crédito também? <Link href="/cards?novo=1" className="font-medium text-primary-700 dark:text-primary-400 hover:underline">Cadastre o cartão</Link> antes de importar a fatura.
        </p>
      )}
    </section>
  )
}
