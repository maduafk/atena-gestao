'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import Modal from '@/components/ui/Modal'
import Button from '@/components/ui/Button'

export const TUTORIAL_EVENT = 'cashexe:tutorial'
export const TUTORIAL_SEEN_KEY = 'cashexe-tutorial-visto'

/** Abre o tutorial de qualquer lugar. */
export function openTutorial() {
  window.dispatchEvent(new Event(TUTORIAL_EVENT))
}

const ICON = {
  hello: 'M5 13l4 4L19 7',
  card: 'M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z',
  upload: 'M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12',
  account: 'M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z',
  repeat: 'M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15',
  people: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z',
  chart: 'M11 3.055A9.001 9.001 0 1020.945 13H11V3.055z M20.488 9H15V3.512A9.025 9.025 0 0120.488 9z',
}

interface Step {
  icon: string
  title: string
  text: string
  points?: string[]
  cta?: { href: string; label: string }
}

const STEPS: Step[] = [
  {
    icon: ICON.hello,
    title: 'Bem-vindo ao Cash.exe',
    text: 'Aqui ficam juntos o dinheiro da conta, os cartões e o que as pessoas te devem. Use só débito e Pix, só crédito ou os dois: cada parte funciona sozinha.',
    points: ['Dá para abrir este tutorial de novo quando quiser, em “Como usar” no menu.'],
  },
  {
    icon: ICON.account,
    title: '1. Conta',
    text: 'O que entra e o que sai no débito, Pix e boleto. Comece pelo Início: em “Na conta agora”, toque em “Acertar” e diga quanto tem no banco.',
    points: ['Salário, aluguel e outros fixos: cadastre uma vez em “Entradas fixas” ou “Saídas fixas” e eles entram sozinhos todo mês.'],
    cta: { href: '/account', label: 'Abrir a conta' },
  },
  {
    icon: ICON.chart,
    title: '2. Dá para gastar hoje',
    text: 'O Início calcula quanto dá para gastar por dia sem faltar para as contas que vêm por aí, até entrar o próximo dinheiro.',
    points: [
      'Limites: diga quanto quer gastar no mês em cada categoria e veja quando está chegando perto.',
      'Cofrinhos: separe dinheiro para uma viagem ou para a reserva, e ele sai dessa conta.',
    ],
    cta: { href: '/account/goals', label: 'Criar um cofrinho' },
  },
  {
    icon: ICON.card,
    title: '3. Cartões',
    text: 'Crédito, débito ou os dois no mesmo cartão. No crédito ele cuida da fatura e das parcelas; no débito mostra quanto saiu com ele.',
    points: ['No crédito, o dia de fechamento decide em qual fatura cada compra cai.', 'Vai importar a fatura? Cadastre o cartão antes.'],
    cta: { href: '/cards?novo=1', label: 'Cadastrar cartão' },
  },
  {
    icon: ICON.upload,
    title: '4. Traga os arquivos do banco',
    text: 'Em “Arquivos do banco”, mande o CSV ou OFX que o app do banco gera. Você confere tudo antes de salvar.',
    points: [
      'Extrato da conta: saídas viram gasto no débito e entradas viram receita.',
      'Fatura do cartão: as compras entram na fatura e as próximas parcelas já ficam nos meses seguintes.',
      'O que já foi lançado não duplica.',
    ],
    cta: { href: '/import', label: 'Importar arquivo' },
  },
  {
    icon: ICON.repeat,
    title: '5. Assinaturas',
    text: 'Netflix, Spotify, academia… Cadastre uma vez, diga se é no cartão ou no débito, e elas entram sozinhas todo mês.',
    cta: { href: '/subscriptions', label: 'Ver assinaturas' },
  },
  {
    icon: ICON.people,
    title: '6. Cobranças',
    text: 'Alguém te deve ou usou seu cartão? Aqui fica quanto cada pessoa deve no mês, com plano semanal e o que já pagou.',
    points: [
      'Compra no seu cartão de crédito: registre como empréstimo na página do cartão. O resto vai em “A receber”.',
      'Se a pessoa também usa o Cash.exe, dá para ligar a conta dela para ela ver o que deve.',
    ],
    cta: { href: '/people', label: 'Ver cobranças' },
  },
  {
    icon: ICON.hello,
    title: '7. Anote pelo Telegram',
    text: 'Ligue o Agiogato em Configurações e mande do seu jeito: “gastei 45 no mercado no débito”, “entrou 1500 na conta”, “guardei 50 na viagem”.',
    cta: { href: '/settings', label: 'Ligar o Telegram' },
  },
]

export default function Tutorial({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const [index, setIndex] = useState(0)

  useEffect(() => {
    if (isOpen) setIndex(0)
  }, [isOpen])

  const close = () => {
    localStorage.setItem(TUTORIAL_SEEN_KEY, '1')
    onClose()
  }

  const step = STEPS[index]
  const last = index === STEPS.length - 1

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      title="Como usar o Cash.exe"
      footer={
        <>
          {index > 0 ? (
            <Button variant="ghost" className="mr-auto" onClick={() => setIndex(index - 1)}>Voltar</Button>
          ) : (
            <Button variant="ghost" className="mr-auto" onClick={close}>Pular</Button>
          )}
          {last ? (
            <Button onClick={close}>Começar</Button>
          ) : (
            <Button onClick={() => setIndex(index + 1)}>Próximo</Button>
          )}
        </>
      }
    >
      <div className="pb-1">
        <div className="flex items-center gap-1.5 mb-5" aria-label={`Passo ${index + 1} de ${STEPS.length}`}>
          {STEPS.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setIndex(i)}
              aria-label={`Ir para o passo ${i + 1}`}
              className={`h-1.5 rounded-full transition-all ${i === index ? 'w-6 bg-primary-500' : i < index ? 'w-3 bg-primary-300 dark:bg-primary-700' : 'w-3 bg-stone-200 dark:bg-neutral-700'}`}
            />
          ))}
        </div>

        <div className="flex items-start gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-ink text-primary-400 dark:bg-primary-400 dark:text-ink shadow-soft" aria-hidden="true">
            <svg className="h-7 w-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              {step.icon.split(' M').map((part, i) => <path key={i} strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.9} d={i === 0 ? part : `M${part}`} />)}
            </svg>
          </span>
          <div className="min-w-0">
            <p className="font-display text-xl font-semibold tracking-[-0.01em] text-ink dark:text-stone-50">{step.title}</p>
            <p className="mt-1.5 text-sm text-stone-600 dark:text-stone-300">{step.text}</p>
          </div>
        </div>

        {step.points && (
          <ul className="mt-4 space-y-2">
            {step.points.map(point => (
              <li key={point} className="flex gap-2.5 text-sm text-stone-700 dark:text-stone-200">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary-500" aria-hidden="true" />
                {point}
              </li>
            ))}
          </ul>
        )}

        {step.cta && (
          <Link href={step.cta.href} onClick={close} className="mt-5 inline-flex items-center gap-1 text-sm font-semibold text-primary-700 dark:text-primary-400 hover:underline">
            {step.cta.label} →
          </Link>
        )}
      </div>
    </Modal>
  )
}

/** No primeiro acesso (nada cadastrado e sem ter visto), o tutorial abre sozinho. */
export function TutorialAutoOpen({ firstTime }: { firstTime: boolean }) {
  useEffect(() => {
    if (firstTime && localStorage.getItem(TUTORIAL_SEEN_KEY) !== '1') openTutorial()
  }, [firstTime])
  return null
}
