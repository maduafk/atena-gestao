import { prisma } from '@/lib/db'
import { CREDIT_CARDS } from '@/lib/card-kind'
import DecimalJS from 'decimal.js'
import { getBalanceFor } from '@/lib/balance-data'
import { savedTotalFor } from '@/lib/goals-data'
import { dailyAllowance, Flow, HORIZON_DAYS } from '@/lib/daily-allowance'
import { addDaysKey, addMonthsKey, daysBetween, keyToUtc, monthEndKey, utcToKey } from '@/lib/brazil-time'
import { getDueDate } from '@/lib/utils'

// O plano do dia: quanto tem agora, o que ainda entra e sai, e quanto dá para gastar hoje.
// Não são server actions: só chamar com o userId de quem já foi conferido.

/** Nome do lançamento que iguala o saldo ao do banco. Não conta como gasto do dia. */
export const BALANCE_ADJUSTMENT = 'Ajuste de saldo'

export interface UpcomingItem {
  date: string
  label: string
  amount: string // positivo entra, negativo sai
  kind: 'in' | 'out' | 'bill' // bill = fatura de cartão
}

export interface DayPlan {
  today: string
  started: boolean // já anotou alguma entrada ou saída (sem isso o saldo não diz nada)
  cash: string // na conta agora (com o que está nos cofrinhos)
  openBills: string // faturas deste mês que ainda não foram pagas
  saved: string // nos cofrinhos
  free: string // cash − openBills − saved
  income: string // entrou no mês até hoje
  spent: string // saiu no mês até hoje
  toPay: string // ainda sai este mês
  toReceive: string // ainda entra este mês
  perDay: string
  left: string
  spentToday: string
  until: string
  days: number
  nextIncome: { date: string; label: string } | null
  short: string
  byBudget: boolean // quem segurou o valor foi o teto do mês
  upcoming: UpcomingItem[]
}

const dec = (value: { toString(): string } | null | undefined) => new DecimalJS(value?.toString() || 0)

/** Entradas e saídas marcadas depois de hoje: já lançadas, contas fixas, assinaturas no débito e próximas faturas. */
export async function upcomingFor(userId: string, today: string, days = HORIZON_DAYS): Promise<UpcomingItem[]> {
  const end = addDaysKey(today, days)
  const range = { gte: keyToUtc(`${today.slice(0, 7)}-01`), lte: keyToUtc(end) }
  const [incomes, debits, rules, subscriptions, cards] = await Promise.all([
    prisma.incomeTransaction.findMany({ where: { userId, date: range }, select: { date: true, amount: true, description: true, recurringId: true } }),
    prisma.debitTransaction.findMany({ where: { userId, date: range }, select: { date: true, amount: true, description: true, recurringId: true, subscriptionId: true } }),
    prisma.recurringTransaction.findMany({ where: { userId, active: true } }),
    prisma.subscription.findMany({ where: { userId, cardId: null } }),
    prisma.card.findMany({ where: { userId, ...CREDIT_CARDS }, select: { id: true, name: true, closingDay: true, dueDay: true } }),
  ])

  const items: UpcomingItem[] = []
  const push = (date: string, label: string, amount: DecimalJS, kind: UpcomingItem['kind']) => {
    if (date > today && date <= end && !amount.isZero()) items.push({ date, label, amount: amount.toFixed(2), kind })
  }
  for (const row of incomes) push(utcToKey(row.date), row.description, dec(row.amount), 'in')
  for (const row of debits) push(utcToKey(row.date), row.description, dec(row.amount).negated(), 'out')

  // O que ainda não foi lançado (o site só lança quando o mês é aberto).
  const launched = new Set(
    incomes.concat(debits).filter(row => row.recurringId).map(row => `${row.recurringId}:${utcToKey(row.date).slice(0, 7)}`)
      .concat(debits.filter(row => row.subscriptionId).map(row => `${row.subscriptionId}:${utcToKey(row.date).slice(0, 7)}`)),
  )
  for (let month = today.slice(0, 7); month <= end.slice(0, 7); month = addMonthsKey(month, 1)) {
    const lastDay = Number(monthEndKey(month).slice(8))
    const dateIn = (day: number, max: number) => `${month}-${String(Math.min(day, max)).padStart(2, '0')}`
    for (const rule of rules) {
      if (launched.has(`${rule.id}:${month}`) || month < utcToKey(rule.createdAt).slice(0, 7)) continue
      const income = rule.kind === 'income'
      push(dateIn(rule.dayOfMonth, 28), rule.description, income ? dec(rule.amount) : dec(rule.amount).negated(), income ? 'in' : 'out')
    }
    for (const sub of subscriptions) {
      const date = dateIn(sub.billingDay, lastDay)
      if (launched.has(`${sub.id}:${month}`) || month < utcToKey(sub.startMonth).slice(0, 7)) continue
      if (sub.canceledAt && date > utcToKey(sub.canceledAt)) continue
      push(date, sub.name, dec(sub.amount).negated(), 'out')
    }
  }

  // Faturas dos próximos meses (a deste mês já sai do saldo).
  if (cards.length > 0) {
    const from = addMonthsKey(today.slice(0, 7), 1)
    const where = { userId, statementMonth: { gte: keyToUtc(`${from}-01`), lte: keyToUtc(end) } }
    const [totals, payments] = await Promise.all([
      prisma.cardInstallment.groupBy({ by: ['cardId', 'statementMonth'], where, _sum: { amount: true } }),
      prisma.cardPayment.groupBy({ by: ['cardId', 'statementMonth'], where, _sum: { amount: true } }),
    ])
    for (const total of totals) {
      const card = cards.find(item => item.id === total.cardId)
      if (!card) continue
      const month = utcToKey(total.statementMonth)
      const paid = payments.find(item => item.cardId === total.cardId && utcToKey(item.statementMonth) === month)
      const open = dec(total._sum.amount).minus(dec(paid?._sum.amount))
      const [y, m] = month.split('-').map(Number)
      const due = getDueDate(new Date(y, m - 1, 1), card.closingDay, card.dueDay)
      const dueKey = `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, '0')}-${String(due.getDate()).padStart(2, '0')}`
      if (open.greaterThan(0)) push(dueKey, `Fatura ${card.name}`, open.negated(), 'bill')
    }
  }

  return items.sort((a, b) => a.date.localeCompare(b.date) || Number(a.amount) - Number(b.amount))
}

/**
 * Dinheiro de agora: saldo do mês sem contar o que está marcado para depois de hoje.
 * O saldo já desconta as faturas em aberto; na conta do banco esse dinheiro ainda está lá.
 */
export async function cashNowFor(userId: string, today: string) {
  const month = today.slice(0, 7)
  const later = { gt: keyToUtc(today), lte: keyToUtc(monthEndKey(month)) }
  const [balance, income, debit] = await Promise.all([
    getBalanceFor(userId, month),
    prisma.incomeTransaction.aggregate({ where: { userId, date: later }, _sum: { amount: true } }),
    prisma.debitTransaction.aggregate({ where: { userId, date: later }, _sum: { amount: true } }),
  ])
  const toReceive = dec(income._sum.amount)
  const toPay = dec(debit._sum.amount)
  const cash = balance.total.plus(balance.openBills).minus(toReceive).plus(toPay)
  return { cash, openBills: balance.openBills, billFunding: balance.billFunding, toReceive, toPay }
}

/** Chame depois de lançar as contas fixas e assinaturas do mês (sync-data). */
export async function dayPlanFor(userId: string, today: string): Promise<DayPlan> {
  const month = today.slice(0, 7)
  const start = keyToUtc(`${month}-01`)
  const soFar = { gte: start, lte: keyToUtc(today) }
  const [now, saved, upcoming, income, spent, todayRows, budget, cardSpending, anyIncome, anyDebit] = await Promise.all([
    cashNowFor(userId, today),
    savedTotalFor(userId),
    upcomingFor(userId, today),
    prisma.incomeTransaction.aggregate({ where: { userId, date: soFar }, _sum: { amount: true } }),
    prisma.debitTransaction.aggregate({ where: { userId, date: soFar }, _sum: { amount: true } }),
    prisma.debitTransaction.aggregate({
      where: { userId, date: keyToUtc(today), recurringId: null, subscriptionId: null, NOT: { description: BALANCE_ADJUSTMENT } },
      _sum: { amount: true },
    }),
    prisma.monthlyBudget.findFirst({ where: { userId, statementMonth: start }, select: { amount: true } }),
    prisma.cardInstallment.aggregate({ where: { userId, statementMonth: start }, _sum: { amount: true } }),
    prisma.incomeTransaction.findFirst({ where: { userId, date: { lte: keyToUtc(today) } }, select: { id: true } }),
    prisma.debitTransaction.findFirst({ where: { userId, date: { lte: keyToUtc(today) } }, select: { id: true } }),
  ])

  const spentToday = dec(todayRows._sum.amount)
  const free = now.cash.minus(now.openBills).minus(saved)
  const flows: Flow[] = upcoming.map(item => ({ date: item.date, amount: new DecimalJS(item.amount), label: item.label }))
  const allowance = dailyAllowance({ today, cash: free, spentToday, flows })

  // Com teto no mês, o valor do dia também respeita o que sobra dele.
  let perDay = allowance.perDay
  let until = allowance.until
  let days = allowance.days
  let byBudget = false
  if (budget) {
    const monthSpent = dec(spent._sum.amount).plus(now.toPay).plus(dec(cardSpending._sum.amount))
    const monthDays = daysBetween(today, monthEndKey(month)) + 1
    const cap = DecimalJS.max(dec(budget.amount).minus(monthSpent).plus(spentToday).div(monthDays), 0).toDecimalPlaces(2, DecimalJS.ROUND_DOWN)
    if (cap.lessThan(perDay)) {
      perDay = cap
      until = monthEndKey(month)
      days = monthDays
      byBudget = true
    }
  }

  return {
    today,
    started: Boolean(anyIncome || anyDebit),
    cash: now.cash.toFixed(2),
    openBills: now.openBills.toFixed(2),
    saved: saved.toFixed(2),
    free: free.toFixed(2),
    income: dec(income._sum.amount).toFixed(2),
    spent: dec(spent._sum.amount).toFixed(2),
    toPay: now.toPay.toFixed(2),
    toReceive: now.toReceive.toFixed(2),
    perDay: perDay.toFixed(2),
    left: perDay.minus(spentToday).toFixed(2),
    spentToday: spentToday.toFixed(2),
    until,
    days,
    nextIncome: !byBudget && allowance.nextIncome ? { date: allowance.nextIncome.date, label: allowance.nextIncome.label } : null,
    short: allowance.short.toFixed(2),
    byBudget,
    upcoming,
  }
}

export interface SpendingCalendar {
  month: string
  firstDay: string | null // antes disso não havia nada anotado
  byDay: Record<string, number> // dia (YYYY-MM-DD) → gasto, sem contas fixas
}

/** Quanto saiu em cada dia, sem as contas fixas e assinaturas: mostra os dias em que não gastou nada. */
export async function spendingCalendarFor(userId: string, month: string): Promise<SpendingCalendar> {
  const [rows, firstDebit, firstIncome] = await Promise.all([
    prisma.debitTransaction.findMany({
      where: {
        userId, recurringId: null, subscriptionId: null, NOT: { description: BALANCE_ADJUSTMENT },
        date: { gte: keyToUtc(`${month}-01`), lte: keyToUtc(monthEndKey(month)) },
      },
      select: { date: true, amount: true },
    }),
    prisma.debitTransaction.aggregate({ where: { userId }, _min: { date: true } }),
    prisma.incomeTransaction.aggregate({ where: { userId }, _min: { date: true } }),
  ])
  const byDay: Record<string, number> = {}
  for (const row of rows) {
    const key = utcToKey(row.date)
    byDay[key] = Number(new DecimalJS(byDay[key] || 0).plus(row.amount.toString()).toFixed(2))
  }
  const first = [firstDebit._min.date, firstIncome._min.date].filter((date): date is Date => Boolean(date)).map(utcToKey).sort()[0] || null
  return { month, firstDay: first, byDay }
}
