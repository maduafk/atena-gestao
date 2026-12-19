import { prisma } from '@/lib/db'
import DecimalJS from 'decimal.js'
import { CREDIT_CARDS } from '@/lib/card-kind'
import { brazilToday, keyToUtc, monthEndKey, utcToKey } from '@/lib/brazil-time'
import { formatStatementMonth, getClosingDate, getCurrentStatementMonthForCard, getDueDate } from '@/lib/utils'

// Os dois lados do Início: a conta (débito e Pix) e os cartões de crédito.
// Não são server actions: só chamar com o userId de quem já foi conferido.

export interface AccountEntry {
  id: string
  kind: 'income' | 'debit'
  description: string
  category: string
  amount: string
  date: string
  cardName: string | null
}

export interface AccountSummary {
  income: string
  debit: string
  entries: AccountEntry[] // os últimos até hoje
}

export async function accountSummaryFor(userId: string, month: string, today = brazilToday(), take = 5): Promise<AccountSummary> {
  const whole = { gte: keyToUtc(`${month}-01`), lte: keyToUtc(monthEndKey(month)) }
  // Conta fixa marcada para mais tarde aparece em "Vem por aí", não aqui.
  const seen = { gte: whole.gte, lte: month === today.slice(0, 7) ? keyToUtc(today) : whole.lte }
  const orderBy = [{ date: 'desc' as const }, { createdAt: 'desc' as const }]
  const [income, debit, incomes, debits] = await Promise.all([
    prisma.incomeTransaction.aggregate({ where: { userId, date: whole }, _sum: { amount: true } }),
    prisma.debitTransaction.aggregate({ where: { userId, date: whole }, _sum: { amount: true } }),
    prisma.incomeTransaction.findMany({ where: { userId, date: seen }, orderBy, take }),
    prisma.debitTransaction.findMany({ where: { userId, date: seen }, orderBy, take, include: { card: { select: { name: true } } } }),
  ])
  const entries = incomes
    .map(row => ({ id: row.id, kind: 'income' as 'income' | 'debit', description: row.description, category: row.category, amount: row.amount.toString(), date: utcToKey(row.date), cardName: null as string | null, at: row.createdAt.getTime() }))
    .concat(debits.map(row => ({ id: row.id, kind: 'debit' as const, description: row.description, category: row.category, amount: row.amount.toString(), date: utcToKey(row.date), cardName: row.card?.name || null, at: row.createdAt.getTime() })))
    .sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at)
    .slice(0, take)
    .map(({ at, ...entry }) => entry)
  return { income: income._sum.amount?.toString() || '0', debit: debit._sum.amount?.toString() || '0', entries }
}

export interface CardBill {
  cardId: string
  name: string
  color: string
  month: string
  total: string
  open: string
  closes: string
  due: string
  closed: boolean
}

function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

/**
 * Faturas para mostrar no Início. Com um mês escolhido, a fatura daquele mês.
 * Sem escolha, a fatura aberta de cada cartão e, se ainda falta pagar, a que já fechou.
 */
export async function cardBillsFor(userId: string, month: string | null, today = brazilToday()): Promise<CardBill[]> {
  const cards = await prisma.card.findMany({ where: { userId, ...CREDIT_CARDS }, orderBy: { createdAt: 'asc' } })
  const bills: CardBill[] = []
  for (const card of cards) {
    const current = getCurrentStatementMonthForCard(card.closingDay)
    const months = month ? [month] : [formatStatementMonth(new Date(current.getFullYear(), current.getMonth() - 1, 1)), formatStatementMonth(current)]
    for (const key of months) {
      const statementMonth = keyToUtc(`${key}-01`)
      const [total, paid] = await Promise.all([
        prisma.cardInstallment.aggregate({ where: { userId, cardId: card.id, statementMonth }, _sum: { amount: true } }),
        prisma.cardPayment.aggregate({ where: { userId, cardId: card.id, statementMonth }, _sum: { amount: true } }),
      ])
      const totalValue = new DecimalJS(total._sum.amount?.toString() || 0)
      const open = DecimalJS.max(totalValue.minus(paid._sum.amount?.toString() || 0), 0)
      if (!month && key !== months[months.length - 1] && open.lessThan(0.01)) continue
      const [y, m] = key.split('-').map(Number)
      const first = new Date(y, m - 1, 1)
      const closes = dateKey(getClosingDate(first, card.closingDay))
      bills.push({
        cardId: card.id, name: card.name, color: card.color || '#1a1a1a', month: key,
        total: totalValue.toFixed(2), open: open.toFixed(2),
        closes, due: dateKey(getDueDate(first, card.closingDay, card.dueDay)), closed: closes < today,
      })
    }
  }
  return bills
}

export interface CardDebitView {
  total: string
  byCategory: { category: string; amount: string }[]
  entries: { id: string; description: string; category: string; amount: string; date: string }[]
}

/** Gastos no débito com um cartão, no mês. */
export async function cardDebitsFor(userId: string, cardId: string, month: string): Promise<CardDebitView> {
  const rows = await prisma.debitTransaction.findMany({
    where: { userId, cardId, date: { gte: keyToUtc(`${month}-01`), lte: keyToUtc(monthEndKey(month)) } },
    orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
  })
  const totals = new Map<string, DecimalJS>()
  for (const row of rows) totals.set(row.category, (totals.get(row.category) || new DecimalJS(0)).plus(row.amount.toString()))
  return {
    total: rows.reduce((sum, row) => sum.plus(row.amount.toString()), new DecimalJS(0)).toFixed(2),
    byCategory: Array.from(totals.entries()).map(([category, amount]) => ({ category, amount: amount.toFixed(2) })).sort((a, b) => Number(b.amount) - Number(a.amount)),
    entries: rows.map(row => ({ id: row.id, description: row.description, category: row.category, amount: row.amount.toString(), date: utcToKey(row.date) })),
  }
}
