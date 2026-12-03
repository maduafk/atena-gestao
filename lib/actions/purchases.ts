'use server'

import { prisma } from '@/lib/db'
import { verifySession } from '@/lib/auth'
import { revalidatePath } from 'next/cache'
import { syncAutoPaidStatements } from '@/lib/actions/autopay'
import { syncSubscriptions } from '@/lib/actions/subscriptions'
import { Decimal } from '@prisma/client/runtime/library'
import { 
  getStatementMonthForPurchase, 
  splitIntoInstallments, 
  addMonths,
  parseStatementMonth,
  parseLocalDate 
} from '@/lib/utils'
import {
  sanitizeDescription,
  sanitizeMoneyValue,
  validateUUID,
  validateDate,
  validateMoneyValue,
  secureLog
} from '@/lib/security'
import DecimalJS from 'decimal.js'
import { matchLoanPurchases } from '@/lib/loan-balance'
import { createPurchaseFor, CreatePurchaseInput } from '@/lib/purchase-data'

export interface PurchaseData {
  id: string
  cardId: string
  description: string
  amountTotal: string
  purchaseDate: Date
  installments: number
  createdAt: Date
}

export type { CreatePurchaseInput }

export async function createPurchase(data: CreatePurchaseInput) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const purchase = await createPurchaseFor(session.userId, data)

  revalidatePath(`/cards/${data.cardId}`)
  revalidatePath('/')

  return purchase
}

export interface InstallmentData {
  id: string
  purchaseId: string
  installmentNumber: number
  amount: string
  statementMonth: Date
  status: 'open' | 'paid'
  description: string
  category: string
  purchaseDate: Date
  totalInstallments: number
}

export async function getInstallmentsForStatement(
  cardId: string, 
  statementMonth: string
): Promise<InstallmentData[]> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  // Assinaturas do cartão entram sozinhas na fatura.
  await syncSubscriptions()

  const monthDate = parseStatementMonth(statementMonth)

  const installments = await prisma.cardInstallment.findMany({
    where: {
      cardId,
      userId: session.userId,
      statementMonth: monthDate,
    },
    include: {
      purchase: true,
    },
    orderBy: [
      { installmentNumber: 'asc' },
      { createdAt: 'asc' },
    ],
  })

  return installments.map(inst => ({
    id: inst.id,
    purchaseId: inst.purchaseId,
    installmentNumber: inst.installmentNumber,
    amount: inst.amount.toString(),
    statementMonth: inst.statementMonth,
    status: inst.status,
    description: inst.purchase.description,
    category: inst.purchase.category,
    purchaseDate: inst.purchase.purchaseDate,
    totalInstallments: inst.purchase.installments,
  }))
}

export async function updatePurchaseDescription(purchaseId: string, description: string) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const trimmed = description.trim()
  if (!trimmed) throw new Error('Descrição é obrigatória')

  const purchase = await prisma.cardPurchase.findFirst({
    where: { id: purchaseId, userId: session.userId },
  })
  if (!purchase) throw new Error('Compra não encontrada')

  await prisma.cardPurchase.update({
    where: { id: purchaseId },
    data: { description: trimmed },
  })

  revalidatePath(`/cards/${purchase.cardId}`)
  revalidatePath('/')
}

function parseLoanText(description: string): { personName: string; detail: string } | null {
  const match = description.match(/^\[Empréstimo\] ([^:]+):(.*)$/)
  return match ? { personName: match[1].trim(), detail: match[2]?.trim() || '' } : null
}

/**
 * Corrige o nome e a categoria de uma compra (vale para todas as parcelas).
 * Compra de empréstimo: dá para trocar a pessoa e o item; o empréstimo ligado a ela muda junto.
 */
export async function updatePurchaseDetails(purchaseId: string, data: { description: string; category: string; personName?: string }) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const description = sanitizeDescription(data.description)
  if (!description) throw new Error('Descrição é obrigatória')
  const category = sanitizeDescription(data.category).slice(0, 60) || 'Outros'

  const purchase = await prisma.cardPurchase.findFirst({
    where: { id: purchaseId, userId: session.userId },
  })
  if (!purchase) throw new Error('Compra não encontrada')

  const oldLoan = parseLoanText(purchase.description)
  if (!oldLoan) {
    await prisma.cardPurchase.update({ where: { id: purchaseId }, data: { description, category } })
  } else {
    // Pode chegar só o item ("Geladeira") ou o texto inteiro ("[Empréstimo] Maria: Geladeira").
    const typed = parseLoanText(description)
    const detail = (typed ? typed.detail : description).trim()
    const personName = sanitizeDescription(data.personName ?? typed?.personName ?? oldLoan.personName).slice(0, 100)
    if (detail.length < 2) throw new Error('Descreva o que foi comprado')
    if (personName.length < 2) throw new Error('Nome da pessoa inválido')

    await prisma.$transaction(async (tx) => {
      await tx.cardPurchase.update({
        where: { id: purchaseId },
        data: { description: `[Empréstimo] ${personName}: ${detail}`, category },
      })
      // O empréstimo não tem ligação direta com a compra: acha pelo cartão, data, valor, pessoa e item antigos.
      const candidates = await tx.cardLoan.findMany({
        where: { userId: session.userId, cardId: purchase.cardId, loanDate: purchase.purchaseDate, amount: purchase.amountTotal },
      })
      const loan = candidates.find(item =>
        item.borrowerName.trim().toLowerCase() === oldLoan.personName.toLowerCase() &&
        item.description.trim().toLowerCase() === oldLoan.detail.toLowerCase()
      )
      if (loan) {
        await tx.cardLoan.update({ where: { id: loan.id }, data: { borrowerName: personName, description: detail } })
      }
    })
    revalidatePath('/people')
  }

  revalidatePath(`/cards/${purchase.cardId}`)
  revalidatePath('/')
  revalidatePath('/analytics')
  revalidatePath('/ledger')
}

export async function getCardAvailability(cardId: string) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const card = await prisma.card.findFirst({
    where: { id: cardId, userId: session.userId },
  })
  if (!card) throw new Error('Cartão não encontrado')

  await syncAutoPaidStatements()
  const openInstallments = await prisma.cardInstallment.aggregate({
    where: { cardId, userId: session.userId, status: 'open' },
    _sum: { amount: true },
  })

  const limit = new DecimalJS(card.creditLimit.toString())
  const used = new DecimalJS(openInstallments._sum.amount?.toString() || '0')
  const available = DecimalJS.max(limit.minus(used), 0)

  return {
    limit: limit.toString(),
    used: used.toString(),
    available: available.toString(),
  }
}

export async function deletePurchase(purchaseId: string) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const purchase = await prisma.cardPurchase.findFirst({
    where: { id: purchaseId, userId: session.userId },
  })

  if (!purchase) throw new Error('Compra não encontrada')

  await prisma.$transaction(async tx => {
    // Compra de empréstimo: o empréstimo da pessoa sai junto (senão ela continuaria devendo).
    const loanText = parseLoanText(purchase.description)
    if (loanText) {
      const candidates = await tx.cardLoan.findMany({
        where: { userId: session.userId, cardId: purchase.cardId, borrowerName: loanText.personName },
      })
      const matches = await matchLoanPurchases(tx, session.userId, candidates)
      const loanId = Array.from(matches.entries()).find(([, matchedPurchase]) => matchedPurchase === purchase.id)?.[0]
      if (loanId) await tx.cardLoan.delete({ where: { id: loanId } })
      const installments = await tx.cardInstallment.findMany({ where: { purchaseId }, select: { id: true } })
      await tx.unpaidCharge.deleteMany({
        where: { userId: session.userId, sourceType: 'loan_installment', sourceId: { in: installments.map(item => item.id) } },
      })
    }
    await tx.cardPurchase.delete({ where: { id: purchaseId } })
  })

  revalidatePath(`/cards/${purchase.cardId}`)
  revalidatePath('/people')
  revalidatePath('/')
}
