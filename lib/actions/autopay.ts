'use server'

import { prisma } from '@/lib/db'
import { verifySession } from '@/lib/auth'
import { revalidatePath } from 'next/cache'
import { Decimal } from '@prisma/client/runtime/library'
import DecimalJS from 'decimal.js'
import { allocatePayment, removePayment } from '@/lib/payment-allocation'
import { AUTO_CONFIRMED_METHOD, AUTO_PAYMENT_METHOD, AUTOPAY_NOTICE_DAYS } from '@/lib/autopay-constants'
import { getDueDate } from '@/lib/utils'

// Faturas vencidas que ficaram em aberto viram "pagas" sozinhas, para o limite do cartão
// não ficar acumulando meses antigos. Por alguns dias aparece um aviso para dizer se não pagou.

function localMonth(date: Date) {
  // Datas do banco (DATE) chegam como meia-noite UTC
  return new Date(date.getUTCFullYear(), date.getUTCMonth(), 1)
}

function monthKey(date: Date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

function startOfToday() {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate())
}

function parseLoan(description: string) {
  const match = description.match(/^\[Empréstimo\] ([^:]+):(.*)$/)
  return match ? { personName: match[1].trim(), detail: match[2]?.trim() || 'Empréstimo' } : null
}

/** Marca como pagas as faturas cujo vencimento já passou. Pode rodar várias vezes: não duplica. */
export async function syncAutoPaidStatements() {
  const session = await verifySession()
  if (!session) return
  const userId = session.userId

  const settings = await prisma.userSettings.findUnique({ where: { userId }, select: { autoPayStatements: true } })
  if (settings && !settings.autoPayStatements) return

  const groups = await prisma.cardInstallment.groupBy({
    by: ['cardId', 'statementMonth'],
    where: { userId, status: 'open' },
  })
  if (groups.length === 0) return

  const [cards, skips] = await Promise.all([
    prisma.card.findMany({ where: { userId }, select: { id: true, closingDay: true, dueDay: true } }),
    prisma.statementAutopaySkip.findMany({ where: { userId }, select: { cardId: true, statementMonth: true } }),
  ])
  const cardById = new Map(cards.map(card => [card.id, card]))
  const skipped = new Set(skips.map(skip => `${skip.cardId}:${monthKey(skip.statementMonth)}`))
  const today = startOfToday()

  for (const group of groups) {
    const card = cardById.get(group.cardId)
    if (!card || skipped.has(`${group.cardId}:${monthKey(group.statementMonth)}`)) continue
    const dueDate = getDueDate(localMonth(group.statementMonth), card.closingDay, card.dueDay)
    if (dueDate >= today) continue // ainda não venceu (o dia do vencimento conta como em dia)

    await prisma.$transaction(async (tx) => {
      // Uma fatura por vez: se duas telas abrirem juntas, só uma cria o pagamento.
      await tx.$queryRaw`SELECT 1 AS ok FROM (SELECT pg_advisory_xact_lock(hashtext(${`autopay:${group.cardId}`}))) AS lock`

      const skip = await tx.statementAutopaySkip.findUnique({
        where: { cardId_statementMonth: { cardId: group.cardId, statementMonth: group.statementMonth } },
      })
      if (skip) return

      const [installmentsAgg, paymentsAgg] = await Promise.all([
        tx.cardInstallment.aggregate({ where: { userId, cardId: group.cardId, statementMonth: group.statementMonth }, _sum: { amount: true } }),
        tx.cardPayment.aggregate({ where: { userId, cardId: group.cardId, statementMonth: group.statementMonth }, _sum: { amount: true } }),
      ])
      const open = new DecimalJS(installmentsAgg._sum.amount?.toString() || '0').minus(paymentsAgg._sum.amount?.toString() || '0')
      if (open.lessThan(0.01)) return

      const payment = await tx.cardPayment.create({
        data: {
          userId,
          cardId: group.cardId,
          statementMonth: group.statementMonth,
          paymentDate: dueDate,
          amount: new Decimal(open.toFixed(2)),
          method: AUTO_PAYMENT_METHOD,
          note: 'Marcada como paga automaticamente depois do vencimento',
        },
      })
      await allocatePayment(tx, { userId, cardId: group.cardId, statementMonth: group.statementMonth, paymentId: payment.id, amount: open })
    })
  }
}

export interface AutoPayItem {
  installmentId: string
  description: string
  personName: string | null // compra de empréstimo: de quem é
  category: string
  installmentLabel: string
  amount: string // quanto desse item o pagamento automático cobriu
}

export interface AutoPayNotice {
  paymentId: string
  cardId: string
  cardName: string
  cardColor: string
  statementMonth: string // YYYY-MM
  amount: string
  expiresAt: string // ISO: até quando o aviso aparece
  items: AutoPayItem[]
}

/** Faturas marcadas como pagas sozinhas nos últimos dias, para a pessoa confirmar ou corrigir. */
export async function getAutoPayNotices(): Promise<AutoPayNotice[]> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const since = new Date(Date.now() - AUTOPAY_NOTICE_DAYS * 86_400_000)
  const payments = await prisma.cardPayment.findMany({
    where: { userId: session.userId, method: AUTO_PAYMENT_METHOD, createdAt: { gte: since } },
    include: {
      card: { select: { name: true, color: true } },
      allocations: {
        include: { installment: { include: { purchase: { select: { description: true, category: true, installments: true } } } } },
      },
    },
    orderBy: [{ statementMonth: 'asc' }, { createdAt: 'asc' }],
  })

  return payments.map(payment => ({
    paymentId: payment.id,
    cardId: payment.cardId,
    cardName: payment.card.name,
    cardColor: payment.card.color,
    statementMonth: monthKey(payment.statementMonth),
    amount: payment.amount.toString(),
    expiresAt: new Date(payment.createdAt.getTime() + AUTOPAY_NOTICE_DAYS * 86_400_000).toISOString(),
    items: payment.allocations
      .map(allocation => {
        const purchase = allocation.installment.purchase
        const loan = parseLoan(purchase.description)
        return {
          installmentId: allocation.installmentId,
          description: loan ? loan.detail : purchase.description,
          personName: loan?.personName ?? null,
          category: purchase.category,
          installmentLabel: `${allocation.installment.installmentNumber}/${purchase.installments}`,
          amount: allocation.amount.toString(),
        }
      })
      .sort((a, b) => Number(Boolean(b.personName)) - Number(Boolean(a.personName)) || Number(b.amount) - Number(a.amount)),
  }))
}

/**
 * O que realmente aconteceu com a fatura marcada como paga sozinha:
 * - all: pagou tudo (o aviso some);
 * - amount: pagou só uma parte (o resto volta a ficar em aberto);
 * - items: não pagou os itens escolhidos (só eles voltam a ficar em aberto).
 */
export async function resolveAutoPayment(input: {
  paymentId: string
  mode: 'all' | 'amount' | 'items'
  amount?: string
  unpaidInstallmentIds?: string[]
}) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  const userId = session.userId

  const payment = await prisma.cardPayment.findFirst({
    where: { id: input.paymentId, userId, method: AUTO_PAYMENT_METHOD },
    include: { allocations: true },
  })
  if (!payment) throw new Error('Esse aviso já foi resolvido')

  if (input.mode === 'all') {
    await prisma.cardPayment.update({ where: { id: payment.id }, data: { method: AUTO_CONFIRMED_METHOD, note: 'Paga (confirmado depois do vencimento)' } })
  } else {
    const total = new DecimalJS(payment.amount.toString())
    let paidAmount: DecimalJS
    let onlyInstallmentIds: string[] | undefined

    if (input.mode === 'amount') {
      const value = new DecimalJS(String(input.amount || '0').replace(/\./g, '').replace(',', '.') || '0')
      if (!value.isFinite() || value.isNegative()) throw new Error('Valor inválido')
      if (value.greaterThan(total)) throw new Error('O valor pago não pode ser maior que a fatura')
      paidAmount = value.toDecimalPlaces(2)
    } else {
      const unpaid = new Set(input.unpaidInstallmentIds ?? [])
      if (unpaid.size === 0) throw new Error('Escolha pelo menos um item que não foi pago')
      const paidAllocations = payment.allocations.filter(allocation => !unpaid.has(allocation.installmentId))
      onlyInstallmentIds = paidAllocations.map(allocation => allocation.installmentId)
      paidAmount = paidAllocations.reduce((sum, allocation) => sum.plus(allocation.amount.toString()), new DecimalJS(0))
    }

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS ok FROM (SELECT pg_advisory_xact_lock(hashtext(${`autopay:${payment.cardId}`}))) AS lock`
      // Essa fatura não é mais marcada como paga sozinha.
      await tx.statementAutopaySkip.upsert({
        where: { cardId_statementMonth: { cardId: payment.cardId, statementMonth: payment.statementMonth } },
        create: { userId, cardId: payment.cardId, statementMonth: payment.statementMonth },
        update: {},
      })
      await removePayment(tx, payment.id)
      if (paidAmount.greaterThan(0)) {
        const replacement = await tx.cardPayment.create({
          data: {
            userId,
            cardId: payment.cardId,
            statementMonth: payment.statementMonth,
            paymentDate: payment.paymentDate,
            amount: new Decimal(paidAmount.toFixed(2)),
            method: 'other',
            note: input.mode === 'amount' ? 'Pago em parte (informado depois do vencimento)' : 'Pago menos os itens marcados como não pagos',
          },
        })
        await allocatePayment(tx, {
          userId,
          cardId: payment.cardId,
          statementMonth: payment.statementMonth,
          paymentId: replacement.id,
          amount: paidAmount,
          onlyInstallmentIds,
        })
      }
    })
  }

  revalidatePath('/')
  revalidatePath(`/cards/${payment.cardId}`)
}
