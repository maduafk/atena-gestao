'use server'

import { prisma } from '@/lib/db'
import { CREDIT_CARDS } from '@/lib/card-kind'
import { verifySession } from '@/lib/auth'
import { formatStatementMonth, getDueDate, parseStatementMonth } from '@/lib/utils'
import DecimalJS from 'decimal.js'
import { validateUUID } from '@/lib/security'
import type { LoanLine } from '@/lib/reconcile'

export interface BillLoansResult {
  cardName: string
  statementMonth: string
  loans: LoanLine[]
  systemTotal: number // total dessa fatura lançado no sistema, para comparar com o arquivo
  people: string[] // todo mundo que já pegou o cartão emprestado, para marcar linhas na mão
}

function parseLoanDescription(description: string) {
  const match = description.match(/^\[Empréstimo\] ([^:]+):(.*)$/)
  if (!match) return { personName: 'Sem nome', detail: description.replace(/^\[Empréstimo\]\s*/, '') }
  return { personName: match[1].trim(), detail: match[2]?.trim() || 'Empréstimo' }
}

/** Parcelas de empréstimo registradas na fatura de um cartão em um mês. Só leitura. */
export async function getBillLoans(cardId: string, statementMonth: string): Promise<BillLoansResult> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  if (!validateUUID(cardId).valid) throw new Error('Cartão inválido')
  if (!/^\d{4}-\d{2}$/.test(statementMonth)) throw new Error('Mês inválido')

  const card = await prisma.card.findFirst({ where: { id: cardId, userId: session.userId }, select: { name: true } })
  if (!card) throw new Error('Cartão não encontrado')

  const monthDate = parseStatementMonth(statementMonth)
  const [installments, borrowers, systemAgg] = await Promise.all([
    prisma.cardInstallment.findMany({
      where: {
        userId: session.userId,
        cardId,
        statementMonth: monthDate,
        purchase: { description: { startsWith: '[Empréstimo]' } },
      },
      include: { purchase: { select: { description: true, purchaseDate: true, installments: true } } },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.cardLoan.findMany({ where: { userId: session.userId }, select: { borrowerName: true }, distinct: ['borrowerName'] }),
    prisma.cardInstallment.aggregate({ where: { userId: session.userId, cardId, statementMonth: monthDate }, _sum: { amount: true } }),
  ])

  const loans: LoanLine[] = installments.map(inst => {
    const parsed = parseLoanDescription(inst.purchase.description)
    return {
      id: inst.id,
      personName: parsed.personName,
      description: parsed.detail,
      amount: Number(inst.amount),
      purchaseDate: inst.purchase.purchaseDate.toISOString().slice(0, 10),
      installmentNumber: inst.installmentNumber,
      installments: inst.purchase.installments,
    }
  })

  const people = new Map<string, string>()
  for (const name of [...loans.map(item => item.personName), ...borrowers.map(item => item.borrowerName)]) {
    const clean = name.trim()
    if (clean && !people.has(clean.toLowerCase())) people.set(clean.toLowerCase(), clean)
  }

  return {
    cardName: card.name,
    statementMonth: formatStatementMonth(monthDate),
    loans,
    systemTotal: Number(systemAgg._sum.amount ?? 0),
    people: Array.from(people.values()).sort((a, b) => a.localeCompare(b, 'pt-BR')),
  }
}

export interface MonthBillCard {
  cardId: string
  name: string
  color: string
  dueDate: string // YYYY-MM-DD
  total: string
  loans: string
  mine: string
  paid: string
  open: string
  items: number
}

export interface MonthBills {
  month: string
  cards: MonthBillCard[]
  total: string
  loans: string
  mine: string
  paid: string
  open: string
  people: { name: string; amount: string; items: number }[]
  categories: { category: string; amount: string }[]
}

/** A fatura do mês de todos os cartões somados, pelo que está lançado no sistema. Só leitura. */
export async function getMonthBills(statementMonth: string): Promise<MonthBills> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  if (!/^\d{4}-\d{2}$/.test(statementMonth)) throw new Error('Mês inválido')
  const userId = session.userId
  const monthDate = parseStatementMonth(statementMonth)

  const [cards, installments, payments] = await Promise.all([
    prisma.card.findMany({ where: { userId, ...CREDIT_CARDS }, orderBy: { createdAt: 'asc' } }),
    prisma.cardInstallment.findMany({
      where: { userId, statementMonth: monthDate },
      select: { cardId: true, amount: true, purchase: { select: { description: true, category: true } } },
    }),
    prisma.cardPayment.groupBy({ by: ['cardId'], where: { userId, statementMonth: monthDate }, _sum: { amount: true } }),
  ])

  const zero = () => new DecimalJS(0)
  const paidByCard = new Map(payments.map(item => [item.cardId, new DecimalJS(item._sum.amount?.toString() || '0')]))
  const people = new Map<string, { name: string; amount: DecimalJS; items: number }>()
  const categories = new Map<string, DecimalJS>()
  const perCard = new Map<string, { total: DecimalJS; loans: DecimalJS; items: number }>()

  for (const item of installments) {
    const amount = new DecimalJS(item.amount.toString())
    const entry = perCard.get(item.cardId) || { total: zero(), loans: zero(), items: 0 }
    entry.total = entry.total.plus(amount)
    entry.items++
    const loan = item.purchase.description.startsWith('[Empréstimo]') ? parseLoanDescription(item.purchase.description) : null
    if (loan) {
      entry.loans = entry.loans.plus(amount)
      const key = loan.personName.toLowerCase()
      const person = people.get(key) || { name: loan.personName, amount: zero(), items: 0 }
      person.amount = person.amount.plus(amount)
      person.items++
      people.set(key, person)
    } else {
      categories.set(item.purchase.category, (categories.get(item.purchase.category) || zero()).plus(amount))
    }
    perCard.set(item.cardId, entry)
  }

  const rows: MonthBillCard[] = cards
    .map(card => {
      const entry = perCard.get(card.id) || { total: zero(), loans: zero(), items: 0 }
      const paid = paidByCard.get(card.id) || zero()
      const due = getDueDate(monthDate, card.closingDay, card.dueDay)
      return {
        cardId: card.id,
        name: card.name,
        color: card.color,
        dueDate: `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, '0')}-${String(due.getDate()).padStart(2, '0')}`,
        total: entry.total.toFixed(2),
        loans: entry.loans.toFixed(2),
        mine: entry.total.minus(entry.loans).toFixed(2),
        paid: paid.toFixed(2),
        open: DecimalJS.max(entry.total.minus(paid), 0).toFixed(2),
        items: entry.items,
      }
    })
    .filter(row => row.items > 0 || Number(row.paid) > 0)

  const add = (field: 'total' | 'loans' | 'mine' | 'paid' | 'open') => rows.reduce((sum, row) => sum.plus(row[field]), zero()).toFixed(2)
  return {
    month: statementMonth,
    cards: rows,
    total: add('total'),
    loans: add('loans'),
    mine: add('mine'),
    paid: add('paid'),
    open: add('open'),
    people: Array.from(people.values())
      .map(person => ({ name: person.name, amount: person.amount.toFixed(2), items: person.items }))
      .sort((a, b) => Number(b.amount) - Number(a.amount)),
    categories: Array.from(categories.entries())
      .map(([category, amount]) => ({ category, amount: amount.toFixed(2) }))
      .sort((a, b) => Number(b.amount) - Number(a.amount)),
  }
}
