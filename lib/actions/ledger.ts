'use server'

import { prisma } from '@/lib/db'
import { verifySession } from '@/lib/auth'
import { addMonths, formatStatementMonth, parseStatementMonth } from '@/lib/utils'

export type LedgerKind = 'card' | 'debit' | 'income'

export interface LedgerRow {
  key: string // único por linha
  kind: LedgerKind
  refId: string // compra (cartão) ou transação (débito/receita), usado para editar
  date: string // data da compra/transação, YYYY-MM-DD
  competence: string // mês de competência (fatura no cartão), YYYY-MM
  account: string
  description: string
  rawDescription: string
  person: string | null // quando é compra de terceiro no cartão
  category: string
  installment: string
  inflow: number
  outflow: number
}

export interface LedgerResult {
  from: string
  to: string
  months: string[]
  rows: LedgerRow[]
  truncated: boolean
}

const MAX_ROWS = 8000

function parseLoan(description: string) {
  const match = description.match(/^\[Empréstimo\] ([^:]+):(.*)$/)
  if (!match) return null
  return { person: match[1].trim(), detail: match[2]?.trim() || 'Empréstimo' }
}

/** Todos os lançamentos (cartão, débito e receitas) de um período, um por linha. */
export async function getLedger(input: { from: string; to: string }): Promise<LedgerResult> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  const userId = session.userId

  if (!/^\d{4}-\d{2}$/.test(input.from) || !/^\d{4}-\d{2}$/.test(input.to)) throw new Error('Período inválido')
  const [from, to] = input.from <= input.to ? [input.from, input.to] : [input.to, input.from]

  const months: string[] = []
  let cursor = parseStatementMonth(from)
  const last = parseStatementMonth(to)
  while (cursor <= last && months.length < 24) {
    months.push(formatStatementMonth(cursor))
    cursor = addMonths(cursor, 1)
  }
  const start = parseStatementMonth(months[0])
  const endExclusive = addMonths(parseStatementMonth(months[months.length - 1]), 1)

  const [installments, debits, incomes] = await Promise.all([
    prisma.cardInstallment.findMany({
      where: { userId, statementMonth: { gte: start, lt: endExclusive } },
      include: {
        purchase: { select: { id: true, description: true, category: true, purchaseDate: true, installments: true } },
        card: { select: { name: true } },
      },
      take: MAX_ROWS,
    }),
    prisma.debitTransaction.findMany({ where: { userId, date: { gte: start, lt: endExclusive } }, take: MAX_ROWS }),
    prisma.incomeTransaction.findMany({ where: { userId, date: { gte: start, lt: endExclusive } }, take: MAX_ROWS }),
  ])

  const rows: LedgerRow[] = [
    ...installments.map(inst => {
      const loan = parseLoan(inst.purchase.description)
      return {
        key: `c:${inst.id}`,
        kind: 'card' as const,
        refId: inst.purchase.id,
        date: inst.purchase.purchaseDate.toISOString().slice(0, 10),
        competence: inst.statementMonth.toISOString().slice(0, 7),
        account: inst.card.name,
        description: loan ? loan.detail : inst.purchase.description,
        rawDescription: inst.purchase.description,
        person: loan ? loan.person : null,
        category: loan ? 'Empréstimos' : inst.purchase.category || 'Outros',
        installment: inst.purchase.installments > 1 ? `${inst.installmentNumber}/${inst.purchase.installments}` : '',
        inflow: 0,
        outflow: Number(inst.amount),
      }
    }),
    ...debits.map(debit => ({
      key: `d:${debit.id}`,
      kind: 'debit' as const,
      refId: debit.id,
      date: debit.date.toISOString().slice(0, 10),
      competence: debit.date.toISOString().slice(0, 7),
      account: 'Conta (débito)',
      description: debit.description,
      rawDescription: debit.description,
      person: null,
      category: debit.category || 'Outros',
      installment: '',
      inflow: 0,
      outflow: Number(debit.amount),
    })),
    ...incomes.map(income => ({
      key: `i:${income.id}`,
      kind: 'income' as const,
      refId: income.id,
      date: income.date.toISOString().slice(0, 10),
      competence: income.date.toISOString().slice(0, 7),
      account: 'Conta (receita)',
      description: income.description,
      rawDescription: income.description,
      person: null,
      category: income.category || 'Outros',
      installment: '',
      inflow: Number(income.amount),
      outflow: 0,
    })),
  ]

  rows.sort((a, b) => a.competence.localeCompare(b.competence) || a.date.localeCompare(b.date) || a.description.localeCompare(b.description, 'pt-BR'))

  return {
    from,
    to,
    months,
    rows,
    truncated: installments.length >= MAX_ROWS || debits.length >= MAX_ROWS || incomes.length >= MAX_ROWS,
  }
}
