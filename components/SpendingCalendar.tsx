'use client'

import { useState } from 'react'
import Card from '@/components/ui/Card'
import type { SpendingCalendar as CalendarData } from '@/lib/plan-data'
import { keyToUtc, monthEndKey, shortDay } from '@/lib/brazil-time'
import { formatCurrency } from '@/lib/utils'

// Um tom só, do claro ao escuro: quanto mais forte, mais gastou no dia.
const STEPS = [
  'bg-orange-100 dark:bg-orange-950',
  'bg-orange-200 dark:bg-orange-900',
  'bg-orange-300 dark:bg-orange-800',
  'bg-orange-400 dark:bg-orange-700',
]
const WEEKDAYS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']

/** Calendário do mês no débito: patinha nos dias sem gastar, laranja mais forte nos dias mais caros. */
export default function SpendingCalendar({ data, today }: { data: CalendarData; today: string }) {
  const [picked, setPicked] = useState<string | null>(null)
  const lastDay = Number(monthEndKey(data.month).slice(8))
  const days = Array.from({ length: lastDay }, (_, i) => `${data.month}-${String(i + 1).padStart(2, '0')}`)
  const offset = keyToUtc(days[0]).getUTCDay()
  const max = Math.max(...Object.values(data.byDay), 0)
  const tracked = (day: string) => data.firstDay !== null && day >= data.firstDay && day <= today
  const free = days.filter(day => tracked(day) && day < today && !data.byDay[day]).length
  const top = Object.entries(data.byDay).sort((a, b) => b[1] - a[1])[0]

  const describe = (day: string) => {
    const spent = data.byDay[day]
    if (spent) return `${shortDay(day)}: saiu ${formatCurrency(spent)}`
    if (day > today) return `${shortDay(day)}: ainda não chegou`
    return tracked(day) ? `${shortDay(day)}: nada gasto` : `${shortDay(day)}: sem anotações ainda`
  }

  return (
    <Card title="Dia a dia no débito" subtitle="Sem contar contas fixas e assinaturas">
      <p className="text-sm text-stone-700 dark:text-stone-200">
        {free > 0
          ? <><span aria-hidden="true">🐾</span> <strong className="font-semibold">{free} {free === 1 ? 'dia' : 'dias'}</strong> sem gastar nada{top ? <span className="text-stone-500 dark:text-stone-400"> · mais caro: {shortDay(top[0])} ({formatCurrency(top[1])})</span> : null}</>
          : top ? <>Dia mais caro: {shortDay(top[0])} ({formatCurrency(top[1])})</> : 'Os dias vão se pintando conforme você anota.'}
      </p>
      <div className="mt-3 grid grid-cols-7 gap-1" onMouseLeave={() => setPicked(null)}>
        {WEEKDAYS.map((label, i) => <span key={i} className="pb-0.5 text-center text-[10.5px] font-medium text-stone-400 dark:text-stone-500" aria-hidden="true">{label}</span>)}
        {Array.from({ length: offset }, (_, i) => <span key={`vazio-${i}`} aria-hidden="true" />)}
        {days.map(day => {
          const spent = data.byDay[day] || 0
          const paw = !spent && tracked(day) && day < today
          const step = spent && max > 0 ? STEPS[Math.min(Math.ceil((spent / max) * STEPS.length), STEPS.length) - 1] : ''
          return (
            <button
              key={day}
              type="button"
              onMouseEnter={() => setPicked(day)}
              onFocus={() => setPicked(day)}
              onClick={() => setPicked(day)}
              aria-label={describe(day)}
              className={`flex h-9 items-center justify-center rounded-lg text-xs tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 ${
                spent ? `${step} font-medium text-ink dark:text-stone-100` : paw ? 'bg-primary-400/15 text-stone-600 dark:text-stone-300' : 'bg-black/[0.025] dark:bg-white/[0.025] text-stone-400 dark:text-stone-500'
              } ${day === today ? 'ring-2 ring-ink dark:ring-stone-100' : picked === day ? 'ring-1 ring-black/30 dark:ring-white/40' : ''}`}
            >
              {paw ? <span aria-hidden="true">🐾</span> : Number(day.slice(8))}
            </button>
          )
        })}
      </div>
      <div className="mt-3 flex items-center justify-between gap-3 text-xs text-stone-500 dark:text-stone-400">
        <span aria-live="polite">{picked ? describe(picked) : 'Toque em um dia para ver quanto saiu'}</span>
        <span className="flex shrink-0 items-center gap-1" aria-hidden="true">
          menos {STEPS.map(step => <span key={step} className={`h-3 w-3 rounded-[3px] ${step}`} />)} mais
        </span>
      </div>
    </Card>
  )
}
