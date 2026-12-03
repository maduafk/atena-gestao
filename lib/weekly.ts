import Decimal from 'decimal.js'

export const WEEKDAY_NAMES = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'] as const

export interface WeeklySlot {
  date: string // YYYY-MM-DD
  suggested: string // quanto cobrar nesse dia (só nas datas que ainda não passaram)
  status: 'past' | 'today' | 'upcoming' | 'paid'
  paid?: string // quanto já entrou valendo por essa semana
}

export interface WeeklyPlan {
  weekday: number
  windowStart: string // dia seguinte ao fechamento anterior
  deadline: string // dia do fechamento desta fatura
  total: string
  paid: string
  remaining: string
  totalSlots: number
  remainingSlots: number
  perWeek: string // valor de cada quarta daqui até o fechamento
  missedWeeks: number // semanas que já passaram sem nenhum pagamento
  missedWeekValue: string // quanto vale cada semana sem pagamento, dividindo o que falta por igual entre as que não foram pagas
  behind: string // soma das semanas que passaram sem pagamento (0 se todas foram pagas)
  slots: WeeklySlot[]
}

function toKey(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

/** Todas as datas do dia da semana em (after, until], ou seja, depois de `after` e até `until` inclusive. */
export function weekdaysBetween(after: Date, until: Date, weekday: number): Date[] {
  const dates: Date[] = []
  const cursor = startOfDay(after)
  cursor.setDate(cursor.getDate() + 1)
  const end = startOfDay(until)
  while (cursor.getDay() !== weekday) cursor.setDate(cursor.getDate() + 1)
  while (cursor <= end) {
    dates.push(new Date(cursor))
    cursor.setDate(cursor.getDate() + 7)
  }
  return dates
}

/** Divide em centavos; os centavos que sobram vão nas primeiras datas para adiantar. */
function splitCents(amount: Decimal, parts: number): Decimal[] {
  if (parts <= 0) return []
  const cents = amount.mul(100).round().toNumber()
  const base = Math.floor(cents / parts)
  let extra = cents - base * parts
  return Array.from({ length: parts }, () => {
    const value = base + (extra > 0 ? 1 : 0)
    if (extra > 0) extra -= 1
    return new Decimal(value).div(100)
  })
}

/**
 * Plano semanal para pagar a fatura de um mês até o fechamento.
 * previousClosing: fechamento da fatura anterior (o ciclo começa no dia seguinte).
 * closing: fechamento desta fatura (prazo final).
 */
export function buildWeeklyPlan(input: {
  total: Decimal.Value
  paid: Decimal.Value
  previousClosing: Date
  closing: Date
  weekday: number
  today?: Date
  payments?: { date: string; amount: Decimal.Value }[] // pagamentos do mês (YYYY-MM-DD)
}): WeeklyPlan {
  const today = startOfDay(input.today ?? new Date())
  const total = Decimal.max(new Decimal(input.total), 0)
  const paid = Decimal.max(new Decimal(input.paid), 0)
  const remaining = Decimal.max(total.minus(paid), 0)

  const dates = weekdaysBetween(input.previousClosing, input.closing, input.weekday)
  const keys = dates.map(toKey)

  // Cada pagamento "ocupa" a semana mais próxima da data dele (pagou na terça, vale pela quarta;
  // pagou na quinta atrasado, vale pela quarta que passou). Semana ocupada não entra na divisão.
  const paidBySlot = new Map<number, Decimal>()
  const dayNumber = (key: string) => {
    const [y, m, d] = key.split('-').map(Number)
    return Date.UTC(y, m - 1, d) / 86_400_000
  }
  for (const payment of [...(input.payments ?? [])].sort((a, b) => a.date.localeCompare(b.date))) {
    if (keys.length === 0) break
    const target = dayNumber(payment.date)
    let best = -1
    for (let i = 0; i < keys.length; i++) {
      if (paidBySlot.has(i)) continue
      if (best === -1 || Math.abs(dayNumber(keys[i]) - target) < Math.abs(dayNumber(keys[best]) - target)) best = i
    }
    if (best === -1) {
      // todas as semanas já têm pagamento: soma na mais próxima
      best = keys.reduce((closest, key, i) => (Math.abs(dayNumber(key) - target) < Math.abs(dayNumber(keys[closest]) - target) ? i : closest), 0)
    }
    paidBySlot.set(best, (paidBySlot.get(best) ?? new Decimal(0)).plus(payment.amount))
  }

  const future = dates.map((date, index) => ({ date, index })).filter(item => item.date >= today)
  const open = future.filter(item => !paidBySlot.has(item.index))
  // Se todas as próximas semanas já foram pagas mas ainda falta algo, cobra na última.
  const targets = remaining.greaterThan(0) && open.length === 0 ? future.slice(-1) : open
  // Datas que já passaram (a de hoje ainda não conta como atraso)
  const elapsed = dates.filter(date => date < today)

  // Se já passou a última data do ciclo, o que falta vira uma cobrança só.
  const shares = targets.length > 0 ? splitCents(remaining, targets.length) : []
  const perWeek = targets.length > 0 ? shares[0] : remaining
  const shareBySlot = new Map(targets.map((item, i) => [item.index, shares[i]]))

  // Atraso só existe quando uma semana passou sem nenhum pagamento. Valor adicionado no meio do mês
  // entra nas próximas semanas e não deixa ninguém "atrasado" por semanas que já foram pagas.
  const missed = dates.filter((date, index) => date < today && !paidBySlot.has(index)).length
  const unpaidWeeks = missed + open.length
  const missedWeekValue = missed > 0 && unpaidWeeks > 0 ? splitCents(remaining, unpaidWeeks)[0] : new Decimal(0)
  const behind = missed > 0 && unpaidWeeks > 0
    ? splitCents(remaining, unpaidWeeks).slice(0, missed).reduce((sum, value) => sum.plus(value), new Decimal(0))
    : new Decimal(0)

  const slots: WeeklySlot[] = dates.map((date, index) => {
    const key = keys[index]
    const paidHere = paidBySlot.get(index)
    const value = shareBySlot.get(index) ?? new Decimal(0)
    if (paidHere && value.isZero()) return { date: key, suggested: '0', status: 'paid' as const, paid: paidHere.toFixed(2) }
    if (date < today) return { date: key, suggested: '0', status: 'past' as const }
    return {
      date: key,
      suggested: value.toFixed(2),
      status: date.getTime() === today.getTime() ? 'today' as const : 'upcoming' as const,
      ...(paidHere ? { paid: paidHere.toFixed(2) } : {}),
    }
  })

  const windowStart = startOfDay(input.previousClosing)
  windowStart.setDate(windowStart.getDate() + 1)

  return {
    weekday: input.weekday,
    windowStart: toKey(windowStart),
    deadline: toKey(input.closing),
    total: total.toFixed(2),
    paid: paid.toFixed(2),
    remaining: remaining.toFixed(2),
    totalSlots: dates.length,
    remainingSlots: targets.length,
    perWeek: perWeek.toFixed(2),
    missedWeeks: missed,
    missedWeekValue: missedWeekValue.toFixed(2),
    behind: behind.toFixed(2),
    slots,
  }
}
