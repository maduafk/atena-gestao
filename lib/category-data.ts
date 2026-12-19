import { prisma } from '@/lib/db'
import DecimalJS from 'decimal.js'
import { addMonthsKey, keyToUtc } from '@/lib/brazil-time'

// Não são server actions: só chamar com o userId de quem já foi conferido.

function monthRange(month: string) {
  return { gte: keyToUtc(`${month}-01`), lt: keyToUtc(`${addMonthsKey(month, 1)}-01`) }
}

/** Gasto do mês por categoria (fatura do mês + débito), do maior para o menor. */
export async function categoryTotalsFor(userId: string, month: string) {
  const range = monthRange(month)
  const [debits, installments] = await Promise.all([
    prisma.debitTransaction.findMany({ where: { userId, date: range }, select: { category: true, amount: true } }),
    prisma.cardInstallment.findMany({ where: { userId, statementMonth: range }, select: { amount: true, purchase: { select: { category: true } } } }),
  ])

  const totals = new Map<string, DecimalJS>()
  const add = (category: string | null, amount: { toString(): string }) => {
    const key = category || 'Outros'
    totals.set(key, (totals.get(key) || new DecimalJS(0)).plus(amount.toString()))
  }
  for (const debit of debits) add(debit.category, debit.amount)
  for (const installment of installments) add(installment.purchase.category, installment.amount)

  return Array.from(totals.entries())
    .map(([category, amount]) => ({ category, amount: amount.toFixed(2) }))
    .sort((a, b) => Number(b.amount) - Number(a.amount))
}

export interface CategoryLimitView {
  category: string
  limit: string | null
  spent: string
  average: string | null // média dos últimos 3 meses com gasto
}

export async function limitsMapFor(userId: string): Promise<Record<string, string>> {
  const rows = await prisma.categoryLimit.findMany({ where: { userId }, select: { category: true, amount: true } })
  return Object.fromEntries(rows.map(row => [row.category, new DecimalJS(row.amount.toString()).toFixed(2)]))
}

export async function categoryLimitsFor(userId: string, month: string): Promise<CategoryLimitView[]> {
  const [limits, current, ...past] = await Promise.all([
    limitsMapFor(userId),
    categoryTotalsFor(userId, month),
    categoryTotalsFor(userId, addMonthsKey(month, -1)),
    categoryTotalsFor(userId, addMonthsKey(month, -2)),
    categoryTotalsFor(userId, addMonthsKey(month, -3)),
  ])
  const spent = new Map(current.map(item => [item.category, item.amount]))
  const history = new Map<string, number[]>()
  for (const totals of past) {
    for (const item of totals) history.set(item.category, (history.get(item.category) || []).concat(Number(item.amount)))
  }
  const names = Object.keys(limits)
    .concat(Array.from(spent.keys()), Array.from(history.keys()))
    .filter((name, index, all) => all.indexOf(name) === index)

  return names
    .map(category => {
      const values = history.get(category)
      return {
        category,
        limit: limits[category] || null,
        spent: spent.get(category) || '0.00',
        average: values ? (values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(2) : null,
      }
    })
    .sort((a, b) => Number(Boolean(b.limit)) - Number(Boolean(a.limit)) || Number(b.spent) - Number(a.spent))
}
