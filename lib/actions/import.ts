'use server'

import { prisma } from '@/lib/db'
import { verifySession } from '@/lib/auth'
import { revalidatePath } from 'next/cache'
import { Decimal } from '@prisma/client/runtime/library'
import DecimalJS from 'decimal.js'
import { addMonths, getStatementMonthForPurchase, parseLocalDate, parseStatementMonth } from '@/lib/utils'
import { descriptionKey } from '@/lib/categorize'
import { sanitizeDescription, validateUUID } from '@/lib/security'

export type ImportDestination =
  | { kind: 'card'; cardId: string; statementMonth: string }
  | { kind: 'account' }

export interface ImportRowInput {
  date: string
  description: string
  baseDescription: string
  amount: string
  direction: 'out' | 'in'
  installment: { current: number; total: number } | null
  externalId: string
  category?: string
}

export interface ImportCheck {
  duplicate: boolean
  historyCategory: string | null
}

const MAX_ROWS = 1000

function validateRows(rows: ImportRowInput[]) {
  if (!Array.isArray(rows) || rows.length === 0) throw new Error('Nenhuma linha para importar')
  if (rows.length > MAX_ROWS) throw new Error(`Máximo de ${MAX_ROWS} linhas por vez`)
  for (const row of rows) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date)) throw new Error(`Data inválida: ${row.date}`)
    const amount = new DecimalJS(row.amount)
    if (!amount.isFinite() || amount.lessThanOrEqualTo(0) || amount.greaterThan(1_000_000)) {
      throw new Error(`Valor inválido em "${row.description}"`)
    }
    if (row.installment) {
      const { current, total } = row.installment
      if (!Number.isInteger(current) || !Number.isInteger(total) || total < 2 || total > 48 || current < 1 || current > total) {
        throw new Error(`Parcela inválida em "${row.description}"`)
      }
    }
  }
}

function dayKey(date: Date) {
  return date.toISOString().slice(0, 10)
}

async function categoryHistory(userId: string): Promise<Map<string, string>> {
  const [purchases, debits] = await Promise.all([
    prisma.cardPurchase.findMany({
      where: { userId, category: { not: 'Outros' } },
      select: { description: true, category: true },
      orderBy: { createdAt: 'desc' },
      take: 3000,
    }),
    prisma.debitTransaction.findMany({
      where: { userId, category: { not: 'Outros' } },
      select: { description: true, category: true },
      orderBy: { createdAt: 'desc' },
      take: 3000,
    }),
  ])
  const map = new Map<string, string>()
  for (const item of [...purchases, ...debits]) {
    const keyText = descriptionKey(item.description)
    if (keyText && !map.has(keyText)) map.set(keyText, item.category)
  }
  return map
}

/** Marca o que já existe no sistema e sugere categoria pelo que você já usou antes. */
export async function checkImport(destination: ImportDestination, rows: ImportRowInput[]): Promise<ImportCheck[]> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  const userId = session.userId
  validateRows(rows)

  const history = await categoryHistory(userId)
  const externalIds = rows.map(row => row.externalId).filter(Boolean)

  if (destination.kind === 'card') {
    if (!validateUUID(destination.cardId).valid) throw new Error('Cartão inválido')
    const card = await prisma.card.findFirst({ where: { id: destination.cardId, userId } })
    if (!card) throw new Error('Cartão não encontrado')

    const monthDate = parseStatementMonth(destination.statementMonth)
    const [byExternal, nearby] = await Promise.all([
      prisma.cardPurchase.findMany({ where: { userId, cardId: card.id, externalId: { in: externalIds } }, select: { externalId: true } }),
      prisma.cardInstallment.findMany({
        where: { userId, cardId: card.id, statementMonth: { gte: addMonths(monthDate, -1), lte: addMonths(monthDate, 1) } },
        include: { purchase: { select: { description: true, installments: true } } },
      }),
    ])
    const knownExternal = new Set(byExternal.map(item => item.externalId))

    return rows.map(row => {
      const rowKey = descriptionKey(row.baseDescription)
      const duplicate = knownExternal.has(row.externalId) || nearby.some(inst => {
        if (descriptionKey(inst.purchase.description) !== rowKey) return false
        if (!new DecimalJS(inst.amount.toString()).equals(row.amount)) return false
        if (row.installment) {
          return inst.purchase.installments === row.installment.total && inst.installmentNumber === row.installment.current
        }
        return inst.purchase.installments === 1
      })
      return { duplicate, historyCategory: history.get(rowKey) || null }
    })
  }

  const dates = rows.map(row => parseLocalDate(row.date))
  const minDate = new Date(Math.min(...dates.map(date => date.getTime())))
  const maxDate = new Date(Math.max(...dates.map(date => date.getTime())))
  maxDate.setDate(maxDate.getDate() + 1)

  const [debits, incomes] = await Promise.all([
    prisma.debitTransaction.findMany({
      where: { userId, OR: [{ externalId: { in: externalIds } }, { date: { gte: minDate, lt: maxDate } }] },
      select: { externalId: true, date: true, amount: true, description: true },
    }),
    prisma.incomeTransaction.findMany({
      where: { userId, OR: [{ externalId: { in: externalIds } }, { date: { gte: minDate, lt: maxDate } }] },
      select: { externalId: true, date: true, amount: true, description: true },
    }),
  ])

  return rows.map(row => {
    const pool = row.direction === 'out' ? debits : incomes
    const rowKey = descriptionKey(row.description)
    const duplicate = pool.some(item =>
      item.externalId === row.externalId ||
      (dayKey(item.date) === row.date &&
        new DecimalJS(item.amount.toString()).equals(row.amount) &&
        descriptionKey(item.description) === rowKey)
    )
    return { duplicate, historyCategory: row.direction === 'out' ? history.get(rowKey) || null : null }
  })
}

export async function importRows(destination: ImportDestination, rows: ImportRowInput[]) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  const userId = session.userId
  validateRows(rows)

  const clean = rows.map(row => ({
    ...row,
    description: sanitizeDescription(row.description).slice(0, 200) || 'Sem descrição',
    baseDescription: sanitizeDescription(row.baseDescription).slice(0, 200) || 'Sem descrição',
    category: sanitizeDescription(row.category || 'Outros').slice(0, 60) || 'Outros',
    externalId: String(row.externalId || '').slice(0, 120) || null,
  }))

  let created = 0

  if (destination.kind === 'card') {
    if (!validateUUID(destination.cardId).valid) throw new Error('Cartão inválido')
    if (!/^\d{4}-\d{2}$/.test(destination.statementMonth)) throw new Error('Mês da fatura inválido')
    const card = await prisma.card.findFirst({ where: { id: destination.cardId, userId } })
    if (!card) throw new Error('Cartão não encontrado')

    const statementMonth = parseStatementMonth(destination.statementMonth)
    const currentStatement = getStatementMonthForPurchase(new Date(), card.closingDay)
    const outgoing = clean.filter(row => row.direction === 'out')

    await prisma.$transaction(async tx => {
      for (const row of outgoing) {
        const total = row.installment?.total ?? 1
        const current = row.installment?.current ?? 1
        const perInstallment = new DecimalJS(row.amount)
        // Na fatura a parcela k/n vem com a data do ciclo; a compra de verdade foi k-1 meses antes.
        const purchaseDate = parseLocalDate(row.date)
        if (current > 1) {
          const day = purchaseDate.getDate()
          purchaseDate.setDate(1)
          purchaseDate.setMonth(purchaseDate.getMonth() - (current - 1))
          const lastDay = new Date(purchaseDate.getFullYear(), purchaseDate.getMonth() + 1, 0).getDate()
          purchaseDate.setDate(Math.min(day, lastDay))
        }
        const purchase = await tx.cardPurchase.create({
          data: {
            userId,
            cardId: card.id,
            description: row.installment ? row.baseDescription : row.description,
            category: row.category,
            amountTotal: new Decimal(perInstallment.times(total).toFixed(2)),
            purchaseDate,
            installments: total,
            externalId: row.externalId,
          },
        })
        // A parcela que veio no arquivo cai na fatura escolhida; as outras, nos meses ao redor.
        await tx.cardInstallment.createMany({
          data: Array.from({ length: total }, (_, index) => {
            const month = addMonths(statementMonth, index + 1 - current)
            return {
              userId,
              cardId: card.id,
              purchaseId: purchase.id,
              installmentNumber: index + 1,
              amount: new Decimal(perInstallment.toFixed(2)),
              statementMonth: month,
              status: month < currentStatement ? 'paid' as const : 'open' as const,
            }
          }),
        })
        created++
      }
    }, { timeout: 120_000, maxWait: 10_000 })

    revalidatePath(`/cards/${card.id}`)
  } else {
    const debits = clean.filter(row => row.direction === 'out')
    const incomes = clean.filter(row => row.direction === 'in')
    await prisma.$transaction([
      prisma.debitTransaction.createMany({
        data: debits.map(row => ({
          userId,
          description: row.description,
          category: row.category,
          amount: new Decimal(row.amount),
          date: parseLocalDate(row.date),
          externalId: row.externalId,
        })),
      }),
      prisma.incomeTransaction.createMany({
        data: incomes.map(row => ({
          userId,
          description: row.description,
          category: row.category,
          amount: new Decimal(row.amount),
          date: parseLocalDate(row.date),
          externalId: row.externalId,
        })),
      }),
    ])
    created = debits.length + incomes.length
    revalidatePath('/debit')
    revalidatePath('/income')
  }

  revalidatePath('/')
  revalidatePath('/analytics')
  return { created }
}
