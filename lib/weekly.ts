import Decimal from 'decimal.js'

export const WEEKDAY_NAMES = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'] as const

export interface WeeklySlot {
  date: string // YYYY-MM-DD
  suggested: string // quanto cobrar nesse dia (só nas datas que ainda não passaram)
  status: 'past' | 'today' | 'upcoming'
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
  idealPerWeek: string // se tivesse dividido igual desde o começo do ciclo
  expectedByToday: string // pelo plano igual, quanto já devia ter entrado até hoje
  behind: string // quanto falta pra ficar em dia com o plano igual (0 se adiantado)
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
}): WeeklyPlan {
  const today = startOfDay(input.today ?? new Date())
  const total = Decimal.max(new Decimal(input.total), 0)
  const paid = Decimal.max(new Decimal(input.paid), 0)
  const remaining = Decimal.max(total.minus(paid), 0)

  const dates = weekdaysBetween(input.previousClosing, input.closing, input.weekday)
  const upcoming = dates.filter(date => date >= today)
  // Datas que já passaram (a de hoje ainda não conta como atraso)
  const elapsed = dates.filter(date => date < today)

  // Se já passou a última data do ciclo, o que falta vira uma cobrança só.
  const shares = upcoming.length > 0 ? splitCents(remaining, upcoming.length) : []
  const perWeek = upcoming.length > 0 ? shares[0] : remaining

  const idealShares = splitCents(total, Math.max(dates.length, 1))
  const expectedByToday = dates.length === 0
    ? total
    : idealShares.slice(0, elapsed.length).reduce((sum, value) => sum.plus(value), new Decimal(0))
  const behind = Decimal.max(expectedByToday.minus(paid), 0)

  let upcomingIndex = 0
  const slots: WeeklySlot[] = dates.map(date => {
    const key = toKey(date)
    if (date < today) return { date: key, suggested: '0', status: 'past' as const }
    const value = shares[upcomingIndex++] ?? new Decimal(0)
    return {
      date: key,
      suggested: value.toFixed(2),
      status: date.getTime() === today.getTime() ? 'today' as const : 'upcoming' as const,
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
    remainingSlots: upcoming.length,
    perWeek: perWeek.toFixed(2),
    idealPerWeek: (idealShares[0] ?? new Decimal(0)).toFixed(2),
    expectedByToday: expectedByToday.toFixed(2),
    behind: behind.toFixed(2),
    slots,
  }
}
