'use server'

import { prisma } from '@/lib/db'
import { verifySession } from '@/lib/auth'
import { revalidatePath } from 'next/cache'
import { Decimal } from '@prisma/client/runtime/library'
import { parseStatementMonth, parseLocalDate } from '@/lib/utils'
import { generateRecurringForMonth } from '@/lib/actions/recurring'
import { syncSubscriptions } from '@/lib/actions/subscriptions'
import { DEBIT_CARDS } from '@/lib/card-kind'

export interface DebitTransactionData {
  id: string
  description: string
  category: string
  amount: string
  date: Date
  createdAt: Date
  cardId: string | null
  cardName: string | null
}

export async function getDebitTransactions(statementMonth: string): Promise<DebitTransactionData[]> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  await generateRecurringForMonth(statementMonth)
  await syncSubscriptions()

  const monthDate = parseStatementMonth(statementMonth)
  const nextMonth = new Date(monthDate)
  nextMonth.setMonth(nextMonth.getMonth() + 1)

  const transactions = await prisma.debitTransaction.findMany({
    where: {
      userId: session.userId,
      date: {
        gte: monthDate,
        lt: nextMonth,
      },
    },
    include: { card: { select: { name: true } } },
    orderBy: { date: 'desc' },
  })

  return transactions.map(t => ({
    id: t.id,
    description: t.description,
    category: t.category,
    amount: t.amount.toString(),
    date: t.date,
    createdAt: t.createdAt,
    cardId: t.cardId,
    cardName: t.card?.name || null,
  }))
}

export interface CreateDebitInput {
  description: string
  amount: string
  date: string
  category?: string
  cardId?: string | null // cartão de débito usado; vazio = Pix, boleto...
}

/** O cartão precisa ser da pessoa e passar no débito. */
async function checkDebitCard(userId: string, cardId?: string | null) {
  if (!cardId) return null
  const card = await prisma.card.findFirst({ where: { id: cardId, userId, ...DEBIT_CARDS }, select: { id: true } })
  if (!card) throw new Error('Cartão não encontrado')
  return card.id
}

export async function createDebitTransaction(data: CreateDebitInput) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  if (!data.description || !data.amount) {
    throw new Error('Descrição e valor são obrigatórios')
  }

  const transaction = await prisma.debitTransaction.create({
    data: {
      userId: session.userId,
      description: data.description,
      category: data.category || 'Outros',
      amount: new Decimal(data.amount),
      date: parseLocalDate(data.date),
      cardId: await checkDebitCard(session.userId, data.cardId),
    },
  })

  revalidatePath('/debit')
  revalidatePath('/')

  return { id: transaction.id }
}

export async function updateDebitTransaction(id: string, data: CreateDebitInput) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  if (!data.description || !data.amount) {
    throw new Error('Descrição e valor são obrigatórios')
  }

  const transaction = await prisma.debitTransaction.findFirst({
    where: { id, userId: session.userId },
  })
  if (!transaction) throw new Error('Transação não encontrada')

  await prisma.debitTransaction.update({
    where: { id },
    data: {
      description: data.description,
      category: data.category || 'Outros',
      amount: new Decimal(data.amount),
      date: parseLocalDate(data.date),
      ...(data.cardId !== undefined ? { cardId: await checkDebitCard(session.userId, data.cardId) } : {}),
    },
  })

  revalidatePath('/debit')
  revalidatePath('/')
}

export async function deleteDebitTransaction(id: string) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const transaction = await prisma.debitTransaction.findFirst({
    where: { id, userId: session.userId },
  })

  if (!transaction) throw new Error('Transação não encontrada')

  await prisma.debitTransaction.delete({ where: { id } })

  revalidatePath('/debit')
  revalidatePath('/')
}

export async function getDebitTotal(statementMonth: string): Promise<string> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const monthDate = parseStatementMonth(statementMonth)
  const nextMonth = new Date(monthDate)
  nextMonth.setMonth(nextMonth.getMonth() + 1)

  const result = await prisma.debitTransaction.aggregate({
    where: {
      userId: session.userId,
      date: {
        gte: monthDate,
        lt: nextMonth,
      },
    },
    _sum: { amount: true },
  })

  return result._sum.amount?.toString() || '0'
}
