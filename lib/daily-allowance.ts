import DecimalJS from 'decimal.js'
import { addDaysKey, monthEndKey } from '@/lib/brazil-time'

// Quanto dá para gastar por dia sem faltar dinheiro para o que já está marcado.
// Para cada dia à frente: (dinheiro de agora + o que entra − o que sai até lá) ÷ dias até lá.
// O menor desses valores é o que aguenta tudo: em geral, o da véspera do próximo salário.

export interface Flow {
  date: string // YYYY-MM-DD, depois de hoje
  amount: DecimalJS // positivo entra, negativo sai
  label: string
}

export interface Allowance {
  perDay: DecimalJS // já contando o que foi gasto hoje
  left: DecimalJS // o que ainda dá para gastar hoje (negativo = passou)
  until: string // até que dia esse dinheiro precisa durar
  days: number // dias até lá, contando hoje
  nextIncome: Flow | null // o que entra logo depois
  short: DecimalJS // quanto vai faltar até lá, mesmo sem gastar mais nada
}

export const HORIZON_DAYS = 30

/** Até que dia olhar: um ciclo inteiro quando há entrada marcada; senão, o fim do mês (no mínimo uma semana). */
export function horizonEnd(today: string, flows: Flow[]) {
  const cycle = addDaysKey(today, HORIZON_DAYS)
  if (flows.some(flow => flow.amount.greaterThan(0) && flow.date > today && flow.date <= cycle)) return cycle
  const week = addDaysKey(today, 6)
  const monthEnd = monthEndKey(today)
  return monthEnd > week ? monthEnd : week
}

export function dailyAllowance({ today, cash, spentToday, flows }: { today: string; cash: DecimalJS; spentToday: DecimalJS; flows: Flow[] }): Allowance {
  const ahead = flows.filter(flow => flow.date > today).sort((a, b) => a.date.localeCompare(b.date))
  const end = horizonEnd(today, ahead)

  let running = cash
  let best: { perDay: DecimalJS; until: string; days: number } | null = null
  let lowest = cash
  let index = 0
  for (let day = today, days = 1; day <= end; day = addDaysKey(day, 1), days++) {
    while (index < ahead.length && ahead[index].date <= day) running = running.plus(ahead[index++].amount)
    if (running.lessThan(lowest)) lowest = running
    const perDay = running.plus(spentToday).div(days)
    if (!best || perDay.lessThan(best.perDay)) best = { perDay, until: day, days }
  }

  const perDay = DecimalJS.max(best!.perDay, 0).toDecimalPlaces(2, DecimalJS.ROUND_DOWN)
  return {
    perDay,
    left: perDay.minus(spentToday),
    until: best!.until,
    days: best!.days,
    nextIncome: ahead.find(flow => flow.amount.greaterThan(0) && flow.date > best!.until) || null,
    short: DecimalJS.max(lowest.negated(), 0),
  }
}
