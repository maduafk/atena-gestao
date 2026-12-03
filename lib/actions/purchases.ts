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

export interface PurchaseData {
  id: string
  cardId: string
  description: string
  amountTotal: string
  purchaseDate: Date
  installments: number
  createdAt: Date
}

export interface CreatePurchaseInput {
  cardId: string
  description: string
  amountTotal: string
  purchaseDate: string
  installments: number
  category?: string
}

export async function createPurchase(data: CreatePurchaseInput) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  // Validar UUID do cartão
  const cardIdValidation = validateUUID(data.cardId)
  if (!cardIdValidation.valid) {
    throw new Error('Cartão inválido')
  }

  // Sanitizar inputs
  const description = sanitizeDescription(data.description)
  const amountStr = sanitizeMoneyValue(data.amountTotal)
  
  // Validar descrição
  if (!description || description.length < 2) {
    throw new Error('Descrição deve ter pelo menos 2 caracteres')
  }

  // Validar valor
  const amountValidation = validateMoneyValue(amountStr)
  if (!amountValidation.valid) {
    throw new Error(amountValidation.error)
  }

  // Validar data
  const dateValidation = validateDate(data.purchaseDate)
  if (!dateValidation.valid) {
    throw new Error(dateValidation.error)
  }

  // Validar parcelas
  if (data.installments < 1 || data.installments > 48) {
    throw new Error('Número de parcelas deve ser entre 1 e 48')
  }

  // Validate card belongs to user
  const card = await prisma.card.findFirst({
    where: { id: data.cardId, userId: session.userId },
  })

  if (!card) {
    secureLog('warn', {
      action: 'purchase_card_not_found',
      userId: session.userId,
      details: { cardId: data.cardId }
    })
    throw new Error('Cartão não encontrado')
  }

  const purchaseDate = parseLocalDate(data.purchaseDate)
  const amountTotal = new DecimalJS(amountStr)
  
  // Validate against card limit
  const cardLimit = new DecimalJS(card.creditLimit.toString())
  if (amountTotal.greaterThan(cardLimit)) {
    throw new Error(`Valor excede o limite do cartão (R$ ${cardLimit.toFixed(2).replace('.', ',')})`)
  }

  // Calculate base statement month and current statement month
  const baseStatementMonth = getStatementMonthForPurchase(purchaseDate, card.closingDay)
  const currentStatementMonth = getStatementMonthForPurchase(new Date(), card.closingDay)
  
  // Split amount into installments
  const installmentAmounts = splitIntoInstallments(amountTotal, data.installments)
  
  // Calculate how much of this purchase will be "open" (future installments only)
  let futureInstallmentsAmount = new DecimalJS(0)
  for (let i = 0; i < data.installments; i++) {
    const statementMonth = addMonths(baseStatementMonth, i)
    // Only count installments from current month onwards
    if (statementMonth >= currentStatementMonth) {
      futureInstallmentsAmount = futureInstallmentsAmount.plus(installmentAmounts[i])
    }
  }

  // Check available limit (limit - open installments). Faturas vencidas não contam.
  await syncAutoPaidStatements()
  const openInstallments = await prisma.cardInstallment.aggregate({
    where: {
      cardId: data.cardId,
      status: 'open',
    },
    _sum: {
      amount: true,
    },
  })
  
  const usedLimit = new DecimalJS(openInstallments._sum.amount?.toString() || '0')
  const availableLimit = cardLimit.minus(usedLimit)
  
  // Only validate against future installments (past ones will be marked as paid)
  if (futureInstallmentsAmount.greaterThan(availableLimit)) {
    throw new Error(`Limite disponível insuficiente. Disponível: R$ ${availableLimit.toFixed(2).replace('.', ',')}`)
  }

  // Create purchase and installments in a transaction
  const purchase = await prisma.$transaction(async (tx) => {
    // Create purchase
    const newPurchase = await tx.cardPurchase.create({
      data: {
        userId: session.userId,
        cardId: data.cardId,
        description: data.description,
        category: data.category || 'Outros',
        amountTotal: new Decimal(data.amountTotal),
        purchaseDate,
        installments: data.installments,
      },
    })

    // Create installments
    for (let i = 0; i < data.installments; i++) {
      const statementMonth = addMonths(baseStatementMonth, i)
      
      // Parcelas de meses anteriores ao atual são marcadas como pagas automaticamente
      const isPastInstallment = statementMonth < currentStatementMonth
      
      await tx.cardInstallment.create({
        data: {
          userId: session.userId,
          cardId: data.cardId,
          purchaseId: newPurchase.id,
          installmentNumber: i + 1,
          amount: new Decimal(installmentAmounts[i].toString()),
          statementMonth,
          status: isPastInstallment ? 'paid' : 'open',
        },
      })
    }

    return newPurchase
  })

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
