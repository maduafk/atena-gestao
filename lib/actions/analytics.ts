'use server'

import { prisma } from '@/lib/db'
import { verifySession } from '@/lib/auth'
import DecimalJS from 'decimal.js'
import { addMonths, formatStatementMonth, parseStatementMonth } from '@/lib/utils'
import { descriptionKey } from '@/lib/categorize'

export interface SpendingItem {
  date: string
  month: string
  description: string
  category: string
  amount: number
  source: 'Cartão' | 'Débito'
  account: string
  installment: string
  isLoan: boolean
}

export interface CategoryTotal {
  category: string
  amount: number
  count: number
  share: number
  previous: number
}

export interface MonthTotal {
  month: string
  card: number
  debit: number
  income: number
  total: number
  byCategory: Record<string, number>
}

export interface MerchantTotal {
  label: string
  category: string
  amount: number
  count: number
}

export interface SpendingAnalysis {
  from: string
  to: string
  months: string[]
  total: number
  card: number
  debit: number
  income: number
  previousTotal: number
  averagePerMonth: number
  loansOnCards: number
  categories: CategoryTotal[]
  byMonth: MonthTotal[]
  merchants: MerchantTotal[]
  biggest: SpendingItem[]
  items: SpendingItem[]
}

function monthsBetween(from: string, to: string): string[] {
  const months: string[] = []
  let cursor = parseStatementMonth(from)
  const end = parseStatementMonth(to)
  while (cursor <= end && months.length < 36) {
    months.push(formatStatementMonth(cursor))
    cursor = addMonths(cursor, 1)
  }
  return months
}

const round = (value: DecimalJS) => Number(value.toFixed(2))

async function loadSpending(userId: string, start: Date, endExclusive: Date): Promise<SpendingItem[]> {
  const [installments, debits] = await Promise.all([
    prisma.cardInstallment.findMany({
      where: { userId, statementMonth: { gte: start, lt: endExclusive } },
      include: {
        purchase: { select: { description: true, category: true, purchaseDate: true, installments: true } },
        card: { select: { name: true } },
      },
    }),
    prisma.debitTransaction.findMany({
      where: { userId, date: { gte: start, lt: endExclusive } },
    }),
  ])

  return [
    ...installments.map(inst => {
      const isLoan = inst.purchase.description.startsWith('[Empréstimo]')
      return {
        date: inst.purchase.purchaseDate.toISOString().slice(0, 10),
        month: inst.statementMonth.toISOString().slice(0, 7),
        description: inst.purchase.description,
        category: isLoan ? 'Empréstimos' : inst.purchase.category || 'Outros',
        amount: Number(inst.amount),
        source: 'Cartão' as const,
        account: inst.card.name,
        installment: inst.purchase.installments > 1 ? `${inst.installmentNumber}/${inst.purchase.installments}` : '',
        isLoan,
      }
    }),
    ...debits.map(debit => ({
      date: debit.date.toISOString().slice(0, 10),
      month: debit.date.toISOString().slice(0, 7),
      description: debit.description,
      category: debit.category || 'Outros',
      amount: Number(debit.amount),
      source: 'Débito' as const,
      account: 'Conta',
      installment: '',
      isLoan: false,
    })),
  ]
}

export async function getSpendingAnalysis(input: { from: string; to: string; includeLoans?: boolean }): Promise<SpendingAnalysis> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  const userId = session.userId

  if (!/^\d{4}-\d{2}$/.test(input.from) || !/^\d{4}-\d{2}$/.test(input.to)) throw new Error('Período inválido')
  const [from, to] = input.from <= input.to ? [input.from, input.to] : [input.to, input.from]
  const months = monthsBetween(from, to)
  const start = parseStatementMonth(months[0])
  const endExclusive = addMonths(parseStatementMonth(months[months.length - 1]), 1)
  const previousStart = addMonths(start, -months.length)

  const [allItems, previousItems, incomes] = await Promise.all([
    loadSpending(userId, start, endExclusive),
    loadSpending(userId, previousStart, start),
    prisma.incomeTransaction.findMany({
      where: { userId, date: { gte: start, lt: endExclusive } },
      select: { amount: true, date: true },
    }),
  ])

  const loansOnCards = allItems.filter(item => item.isLoan).reduce((sum, item) => sum.plus(item.amount), new DecimalJS(0))
  const items = input.includeLoans ? allItems : allItems.filter(item => !item.isLoan)
  const previous = input.includeLoans ? previousItems : previousItems.filter(item => !item.isLoan)

  const sum = (list: SpendingItem[]) => list.reduce((total, item) => total.plus(item.amount), new DecimalJS(0))
  const total = sum(items)
  const previousTotal = sum(previous)

  const previousByCategory = new Map<string, DecimalJS>()
  for (const item of previous) {
    previousByCategory.set(item.category, (previousByCategory.get(item.category) || new DecimalJS(0)).plus(item.amount))
  }

  const categoryMap = new Map<string, { amount: DecimalJS; count: number }>()
  for (const item of items) {
    const entry = categoryMap.get(item.category) || { amount: new DecimalJS(0), count: 0 }
    entry.amount = entry.amount.plus(item.amount)
    entry.count++
    categoryMap.set(item.category, entry)
  }
  const categories: CategoryTotal[] = Array.from(categoryMap.entries())
    .map(([category, entry]) => ({
      category,
      amount: round(entry.amount),
      count: entry.count,
      share: total.isZero() ? 0 : Number(entry.amount.div(total).toFixed(4)),
      previous: round(previousByCategory.get(category) || new DecimalJS(0)),
    }))
    .sort((a, b) => b.amount - a.amount)

  const byMonth: MonthTotal[] = months.map(month => {
    const list = items.filter(item => item.month === month)
    const byCategory: Record<string, number> = {}
    for (const item of list) byCategory[item.category] = Number(((byCategory[item.category] || 0) + item.amount).toFixed(2))
    const card = sum(list.filter(item => item.source === 'Cartão'))
    const debit = sum(list.filter(item => item.source === 'Débito'))
    const income = incomes
      .filter(item => item.date.toISOString().slice(0, 7) === month)
      .reduce((acc, item) => acc.plus(item.amount.toString()), new DecimalJS(0))
    return { month, card: round(card), debit: round(debit), income: round(income), total: round(card.plus(debit)), byCategory }
  })

  const merchantMap = new Map<string, { label: string; category: string; amount: DecimalJS; count: number }>()
  for (const item of items) {
    const merchantKey = descriptionKey(item.description) || item.description
    const entry = merchantMap.get(merchantKey) || { label: item.description.replace(/^\[Empréstimo\]\s*/, ''), category: item.category, amount: new DecimalJS(0), count: 0 }
    entry.amount = entry.amount.plus(item.amount)
    entry.count++
    merchantMap.set(merchantKey, entry)
  }
  const merchants = Array.from(merchantMap.values())
    .map(entry => ({ label: entry.label, category: entry.category, amount: round(entry.amount), count: entry.count }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 25)

  const sorted = [...items].sort((a, b) => a.date.localeCompare(b.date))
  const income = incomes.reduce((acc, item) => acc.plus(item.amount.toString()), new DecimalJS(0))

  return {
    from,
    to,
    months,
    total: round(total),
    card: round(sum(items.filter(item => item.source === 'Cartão'))),
    debit: round(sum(items.filter(item => item.source === 'Débito'))),
    income: round(income),
    previousTotal: round(previousTotal),
    averagePerMonth: round(total.div(months.length)),
    loansOnCards: round(loansOnCards),
    categories,
    byMonth,
    merchants,
    biggest: [...items].sort((a, b) => b.amount - a.amount).slice(0, 15),
    items: sorted.slice(0, 5000),
  }
}
