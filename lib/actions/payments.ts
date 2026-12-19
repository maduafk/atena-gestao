'use server'

import { prisma } from '@/lib/db'
import { CREDIT_CARDS } from '@/lib/card-kind'
import { verifySession } from '@/lib/auth'
import { revalidatePath } from 'next/cache'
import { Decimal } from '@prisma/client/runtime/library'
import { parseStatementMonth, parseLocalDate } from '@/lib/utils'
import DecimalJS from 'decimal.js'
import { syncAutoPaidStatements } from '@/lib/actions/autopay'
import { allocatePayment, removePayment } from '@/lib/payment-allocation'
import { AUTO_CONFIRMED_METHOD, AUTO_PAYMENT_METHOD } from '@/lib/autopay-constants'

export interface StatementSummary {
  statementTotal: string
  paidTotal: string
  openTotal: string
}

export async function getStatementSummary(
  cardId: string,
  statementMonth: string
): Promise<StatementSummary> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const monthDate = parseStatementMonth(statementMonth)
  await syncAutoPaidStatements()

  // Get total of installments for this statement
  const installmentsAgg = await prisma.cardInstallment.aggregate({
    where: {
      cardId,
      userId: session.userId,
      statementMonth: monthDate,
    },
    _sum: { amount: true },
  })

  // Get total payments for this statement
  const paymentsAgg = await prisma.cardPayment.aggregate({
    where: {
      cardId,
      userId: session.userId,
      statementMonth: monthDate,
    },
    _sum: { amount: true },
  })

  const statementTotal = new DecimalJS(installmentsAgg._sum.amount?.toString() || '0')
  const paidTotal = new DecimalJS(paymentsAgg._sum.amount?.toString() || '0')
  const openTotal = statementTotal.minus(paidTotal)

  return {
    statementTotal: statementTotal.toString(),
    paidTotal: paidTotal.toString(),
    openTotal: openTotal.greaterThan(0) ? openTotal.toString() : '0',
  }
}

export interface CreatePaymentInput {
  cardId: string
  statementMonth: string
  amount: string
  paymentDate: string
  method: string
  note?: string
}

export async function createPayment(data: CreatePaymentInput) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  // Validate card belongs to user
  const card = await prisma.card.findFirst({
    where: { id: data.cardId, userId: session.userId, ...CREDIT_CARDS },
  })

  if (!card) throw new Error('Cartão não encontrado')

  const monthDate = parseStatementMonth(data.statementMonth)
  const paymentAmount = new DecimalJS(data.amount)

  // Check open total
  const summary = await getStatementSummary(data.cardId, data.statementMonth)
  const openTotal = new DecimalJS(summary.openTotal)

  if (paymentAmount.greaterThan(openTotal)) {
    throw new Error(`Valor do pagamento excede o total em aberto (${summary.openTotal})`)
  }

  if (paymentAmount.lessThanOrEqualTo(0)) {
    throw new Error('Valor do pagamento deve ser maior que zero')
  }

  // Create payment and allocate to installments
  await prisma.$transaction(async (tx) => {
    // Create payment
    const payment = await tx.cardPayment.create({
      data: {
        userId: session.userId,
        cardId: data.cardId,
        statementMonth: monthDate,
        paymentDate: parseLocalDate(data.paymentDate),
        amount: new Decimal(data.amount),
        method: data.method || 'other',
        note: data.note || null,
      },
    })

    await allocatePayment(tx, {
      userId: session.userId,
      cardId: data.cardId,
      statementMonth: monthDate,
      paymentId: payment.id,
      amount: paymentAmount,
    })

    return payment
  })

  revalidatePath(`/cards/${data.cardId}`)
  revalidatePath('/')
}

export async function deletePayment(paymentId: string) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const payment = await prisma.cardPayment.findFirst({
    where: { id: paymentId, userId: session.userId },
    include: { allocations: true },
  })

  if (!payment) throw new Error('Pagamento não encontrado')

  await prisma.$transaction(async (tx) => {
    // Estornou um pagamento automático: essa fatura não é mais marcada como paga sozinha.
    if (payment.method === AUTO_PAYMENT_METHOD || payment.method === AUTO_CONFIRMED_METHOD) {
      await tx.statementAutopaySkip.upsert({
        where: { cardId_statementMonth: { cardId: payment.cardId, statementMonth: payment.statementMonth } },
        create: { userId: session.userId, cardId: payment.cardId, statementMonth: payment.statementMonth },
        update: {},
      })
    }
    await removePayment(tx, payment.id)
  })

  revalidatePath(`/cards/${payment.cardId}`)
  revalidatePath('/')
}

export interface PaymentData {
  id: string
  amount: string
  paymentDate: Date
  method: string
  note: string | null
  createdAt: Date
}

export async function getPaymentsForStatement(
  cardId: string,
  statementMonth: string
): Promise<PaymentData[]> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const monthDate = parseStatementMonth(statementMonth)

  const payments = await prisma.cardPayment.findMany({
    where: {
      cardId,
      userId: session.userId,
      statementMonth: monthDate,
    },
    orderBy: { paymentDate: 'desc' },
  })

  return payments.map(p => ({
    id: p.id,
    amount: p.amount.toString(),
    paymentDate: p.paymentDate,
    method: p.method,
    note: p.note,
    createdAt: p.createdAt,
  }))
}
