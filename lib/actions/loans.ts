'use server'

import { prisma } from '@/lib/db'
import { CREDIT_CARDS } from '@/lib/card-kind'
import { verifySession } from '@/lib/auth'
import { revalidatePath } from 'next/cache'
import { Decimal } from '@prisma/client/runtime/library'
import DecimalJS from 'decimal.js'
import { getLoanBalances, loanPurchaseDescription, matchLoanPurchases } from '@/lib/loan-balance'
import { getStatementMonthForPurchase, splitIntoInstallments, addMonths, parseLocalDate, getCurrentStatementMonthForCard, formatMonthDisplay } from '@/lib/utils'
import {
  sanitizeString,
  sanitizeDescription,
  sanitizeMoneyValue,
  validateUUID,
  validateDate,
  validateMoneyValue,
  secureLog
} from '@/lib/security'

export interface LoanData {
  id: string
  cardId: string
  borrowerName: string
  description: string
  amount: string
  loanDate: Date
  paidAmount: string
  paidAt: Date | null
  status: 'pending' | 'partial' | 'paid'
  remainingAmount: string
  installments: number // parcelas na fatura
  installmentsPassed: number // parcelas de faturas que já passaram
  createdAt: Date
}

export interface CreateLoanInput {
  cardId: string
  borrowerName: string
  description: string
  amount: string
  loanDate: string
  installments: number
}

export async function createLoan(data: CreateLoanInput) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  // Validar UUID do cartão
  const cardIdValidation = validateUUID(data.cardId)
  if (!cardIdValidation.valid) {
    throw new Error('Cartão inválido')
  }

  // Sanitizar inputs
  const borrowerName = sanitizeString(data.borrowerName).slice(0, 100)
  const description = sanitizeDescription(data.description)
  const amountStr = sanitizeMoneyValue(data.amount)

  // Validações
  if (!borrowerName || borrowerName.length < 2) {
    throw new Error('Nome deve ter pelo menos 2 caracteres')
  }

  if (!description || description.length < 2) {
    throw new Error('Descrição deve ter pelo menos 2 caracteres')
  }

  const amountValidation = validateMoneyValue(amountStr)
  if (!amountValidation.valid) {
    throw new Error(amountValidation.error)
  }

  const dateValidation = validateDate(data.loanDate)
  if (!dateValidation.valid) {
    throw new Error(dateValidation.error)
  }

  const installments = data.installments || 1
  if (installments < 1 || installments > 48) {
    throw new Error('Número de parcelas deve ser entre 1 e 48')
  }

  // Validate card belongs to user
  const card = await prisma.card.findFirst({
    where: { id: data.cardId, userId: session.userId, ...CREDIT_CARDS },
  })

  if (!card) {
    secureLog('warn', {
      action: 'loan_card_not_found',
      userId: session.userId,
      details: { cardId: data.cardId }
    })
    throw new Error('Cartão não encontrado')
  }

  const amount = new DecimalJS(amountStr)
  const loanDate = parseLocalDate(data.loanDate)
  const baseStatementMonth = getStatementMonthForPurchase(loanDate, card.closingDay)

  // Split amount into installments
  const installmentAmounts = splitIntoInstallments(amount, installments)

  // Create loan, purchase and installments in a transaction

  // Create loan, purchase and installments in a transaction
  const loan = await prisma.$transaction(async (tx: any) => {
    // Create loan record
    const newLoan = await tx.cardLoan.create({
      data: {
        userId: session.userId,
        cardId: data.cardId,
        borrowerName: data.borrowerName,
        description: data.description,
        amount: new Decimal(data.amount),
        loanDate,
        status: 'pending',
      },
    })

    // Create a purchase so it appears on the card statement
    const purchase = await tx.cardPurchase.create({
      data: {
        userId: session.userId,
        cardId: data.cardId,
        description: `[Empréstimo] ${data.borrowerName}: ${data.description}`,
        amountTotal: new Decimal(data.amount),
        purchaseDate: loanDate,
        installments,
      },
    })

    // Create installments
    for (let i = 0; i < installments; i++) {
      const statementMonth = addMonths(baseStatementMonth, i)
      
      await tx.cardInstallment.create({
        data: {
          userId: session.userId,
          cardId: data.cardId,
          purchaseId: purchase.id,
          installmentNumber: i + 1,
          amount: new Decimal(installmentAmounts[i].toString()),
          statementMonth,
          status: 'open',
        },
      })
    }

    return newLoan
  })

  revalidatePath(`/cards/${data.cardId}`)
  revalidatePath('/')
  return loan
}

export async function getLoansForCard(cardId: string): Promise<LoanData[]> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const loans = await prisma.cardLoan.findMany({
    where: { cardId, userId: session.userId },
    orderBy: { loanDate: 'desc' },
  })
  const balances = await getLoanBalances(session.userId, loans)
  const order = { pending: 0, partial: 1, paid: 2 }

  return loans
    .map(loan => {
      const balance = balances.get(loan.id)!
      return {
        id: loan.id,
        cardId: loan.cardId,
        borrowerName: loan.borrowerName,
        description: loan.description,
        amount: loan.amount.toString(),
        loanDate: loan.loanDate,
        paidAmount: balance.paid.toFixed(2),
        paidAt: loan.paidAt,
        status: balance.status,
        remainingAmount: balance.remaining.toFixed(2),
        installments: balance.installments,
        installmentsPassed: balance.installmentsPassed,
        createdAt: loan.createdAt,
      }
    })
    .sort((a, b) => order[a.status] - order[b.status])
}

// Get unique borrower names for autocomplete - from ALL user's cards
export async function getBorrowerNames(cardId?: string): Promise<string[]> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  // Busca nomes de TODOS os cartões do usuário para compartilhar pessoas
  const loans = await prisma.cardLoan.findMany({
    where: {
      userId: session.userId,
    },
    select: {
      borrowerName: true,
    },
    distinct: ['borrowerName'],
    orderBy: {
      borrowerName: 'asc',
    },
  })

  // Quem foi tirado da lista de cobranças não aparece nas sugestões
  const archived = await prisma.personPaymentPlan.findMany({
    where: { userId: session.userId, frequency: { startsWith: 'archived:' } },
    select: { personName: true },
  })
  const hidden = new Set(archived.map(plan => plan.personName.trim().toLowerCase()))
  return loans.map(l => l.borrowerName).filter(name => !hidden.has(name.trim().toLowerCase()))
}

export async function getLoansSummaryByBorrower(cardId: string) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const loans = await prisma.cardLoan.findMany({
    where: { cardId, userId: session.userId },
  })
  const balances = await getLoanBalances(session.userId, loans)

  // Group by borrower (só o que ainda está em aberto)
  const byBorrower: Record<string, { total: DecimalJS, paid: DecimalJS, count: number }> = {}

  for (const loan of loans) {
    const balance = balances.get(loan.id)!
    if (balance.status === 'paid') continue
    const name = loan.borrowerName
    if (!byBorrower[name]) {
      byBorrower[name] = { total: new DecimalJS(0), paid: new DecimalJS(0), count: 0 }
    }
    byBorrower[name].total = byBorrower[name].total.plus(loan.amount.toString())
    byBorrower[name].paid = byBorrower[name].paid.plus(balance.paid)
    byBorrower[name].count++
  }

  return Object.entries(byBorrower).map(([name, data]) => ({
    borrowerName: name,
    totalOwed: data.total.minus(data.paid).toString(),
    totalLoaned: data.total.toString(),
    totalPaid: data.paid.toString(),
    loanCount: data.count,
  }))
}

export interface RegisterLoanPaymentInput {
  loanId: string
  amount: string
}

export async function registerLoanPayment(data: RegisterLoanPaymentInput) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const loan = await prisma.cardLoan.findFirst({
    where: { id: data.loanId, userId: session.userId },
  })

  if (!loan) throw new Error('Empréstimo não encontrado')

  const paymentAmount = new DecimalJS(data.amount)
  const totalAmount = new DecimalJS(loan.amount.toString())
  // O que já passou nas faturas conta como pago; o pagamento novo soma em cima disso.
  const balance = (await getLoanBalances(session.userId, [loan])).get(loan.id)!
  const currentPaid = balance.paid
  const remaining = balance.remaining

  if (paymentAmount.lessThanOrEqualTo(0)) {
    throw new Error('Valor deve ser maior que zero')
  }

  if (paymentAmount.greaterThan(remaining)) {
    throw new Error(`Valor maior que o que falta (R$ ${remaining.toFixed(2).replace('.', ',')})`)
  }

  const newPaidAmount = currentPaid.plus(paymentAmount)
  const isFullyPaid = newPaidAmount.greaterThanOrEqualTo(totalAmount)

  await prisma.cardLoan.update({
    where: { id: data.loanId },
    data: {
      paidAmount: new Decimal(newPaidAmount.toString()),
      status: isFullyPaid ? 'paid' : 'partial',
      paidAt: isFullyPaid ? new Date() : null,
    },
  })

  revalidatePath(`/cards/${loan.cardId}`)
  revalidatePath('/people')
  revalidatePath('/')
}

export async function deleteLoan(loanId: string) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const loan = await prisma.cardLoan.findFirst({
    where: { id: loanId, userId: session.userId },
  })

  if (!loan) throw new Error('Empréstimo não encontrado')

  // Apaga o empréstimo e também a compra dele no cartão (com as parcelas), para não ficar na fatura.
  await prisma.$transaction(async tx => {
    const purchaseId = (await matchLoanPurchases(tx, session.userId, [loan])).get(loan.id)
    if (purchaseId) {
      const installments = await tx.cardInstallment.findMany({ where: { purchaseId }, select: { id: true } })
      await tx.unpaidCharge.deleteMany({
        where: { userId: session.userId, sourceType: 'loan_installment', sourceId: { in: installments.map(item => item.id) } },
      })
      await tx.cardPurchase.delete({ where: { id: purchaseId } })
    }
    await tx.cardLoan.delete({ where: { id: loanId } })
  })

  revalidatePath(`/cards/${loan.cardId}`)
  revalidatePath('/people')
  revalidatePath('/')
}

// ---------- ver e editar um empréstimo ----------

export type LoanInstallmentState = 'paid' | 'unpaid' | 'current' | 'future'

export interface LoanDetail extends LoanData {
  cardName: string
  schedule: { number: number; month: string; label: string; amount: string; state: LoanInstallmentState }[]
}

const utcMonthKey = (date: Date) => `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
const localMonthKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`

/** Um empréstimo com as parcelas mês a mês: o que já passou (pago), o que foi marcado como não pago e o que vem. */
export async function getLoanDetail(loanId: string): Promise<LoanDetail> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  if (!validateUUID(loanId).valid) throw new Error('Empréstimo inválido')

  const loan = await prisma.cardLoan.findFirst({ where: { id: loanId, userId: session.userId } })
  if (!loan) throw new Error('Empréstimo não encontrado')
  const card = await prisma.card.findFirst({ where: { id: loan.cardId, userId: session.userId }, select: { name: true, closingDay: true } })

  const balance = (await getLoanBalances(session.userId, [loan])).get(loan.id)!
  const [installments, flags] = balance.purchaseId
    ? await Promise.all([
        prisma.cardInstallment.findMany({
          where: { userId: session.userId, purchaseId: balance.purchaseId },
          orderBy: { installmentNumber: 'asc' },
          select: { id: true, installmentNumber: true, amount: true, statementMonth: true },
        }),
        prisma.unpaidCharge.findMany({ where: { userId: session.userId, sourceType: 'loan_installment' }, select: { sourceId: true } }),
      ])
    : [[], []]
  const unpaid = new Set(flags.map(flag => flag.sourceId))
  const current = localMonthKey(getCurrentStatementMonthForCard(card?.closingDay ?? 1))

  return {
    id: loan.id,
    cardId: loan.cardId,
    cardName: card?.name ?? '',
    borrowerName: loan.borrowerName,
    description: loan.description,
    amount: loan.amount.toString(),
    loanDate: loan.loanDate,
    paidAmount: balance.paid.toFixed(2),
    paidAt: loan.paidAt,
    status: balance.status,
    remainingAmount: balance.remaining.toFixed(2),
    installments: balance.installments,
    installmentsPassed: balance.installmentsPassed,
    createdAt: loan.createdAt,
    schedule: installments.map(item => {
      const month = utcMonthKey(item.statementMonth)
      const [y, m] = month.split('-').map(Number)
      const state: LoanInstallmentState = month < current ? (unpaid.has(item.id) ? 'unpaid' : 'paid') : month === current ? 'current' : 'future'
      return { number: item.installmentNumber, month, label: formatMonthDisplay(new Date(y, m - 1, 1)), amount: item.amount.toString(), state }
    }),
  }
}

export interface UpdateLoanInput {
  loanId: string
  borrowerName: string
  description: string
  amount: string
  loanDate: string
  installments: number
}

/**
 * Corrige um empréstimo. Nome e item mudam junto na compra do cartão.
 * Valor, data ou parcelas refazem as parcelas na fatura, mantendo o que já estava pago
 * ou marcado como "não pagou" no mesmo mês.
 */
export async function updateLoan(data: UpdateLoanInput) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  if (!validateUUID(data.loanId).valid) throw new Error('Empréstimo inválido')

  const borrowerName = sanitizeString(data.borrowerName).slice(0, 100)
  const description = sanitizeDescription(data.description)
  const amountStr = sanitizeMoneyValue(data.amount)
  if (!borrowerName || borrowerName.length < 2) throw new Error('Nome deve ter pelo menos 2 caracteres')
  if (!description || description.length < 2) throw new Error('Descrição deve ter pelo menos 2 caracteres')
  const amountValidation = validateMoneyValue(amountStr)
  if (!amountValidation.valid) throw new Error(amountValidation.error)
  const dateValidation = validateDate(data.loanDate)
  if (!dateValidation.valid) throw new Error(dateValidation.error)
  const installments = Math.trunc(Number(data.installments) || 1)
  if (installments < 1 || installments > 48) throw new Error('Número de parcelas deve ser entre 1 e 48')

  const loan = await prisma.cardLoan.findFirst({ where: { id: data.loanId, userId: session.userId } })
  if (!loan) throw new Error('Empréstimo não encontrado')
  const card = await prisma.card.findFirst({ where: { id: loan.cardId, userId: session.userId } })
  if (!card) throw new Error('Cartão não encontrado')

  const amount = new DecimalJS(amountStr)
  const loanDate = parseLocalDate(data.loanDate)
  // Já recebido à mão não passa do valor novo.
  const manualPaid = DecimalJS.min(new DecimalJS(loan.paidAmount.toString()), amount)

  await prisma.$transaction(async tx => {
    const purchaseId = (await matchLoanPurchases(tx, session.userId, [loan])).get(loan.id)
    if (purchaseId) {
      const purchase = await tx.cardPurchase.findUnique({ where: { id: purchaseId } })
      const old = await tx.cardInstallment.findMany({
        where: { purchaseId },
        select: { id: true, statementMonth: true, status: true, amount: true },
      })
      const sameDay = purchase && purchase.purchaseDate.toISOString().slice(0, 10) === data.loanDate
      const changed = !purchase || !amount.equals(purchase.amountTotal.toString()) || !sameDay || old.length !== installments

      if (changed) {
        const flags = await tx.unpaidCharge.findMany({
          where: { userId: session.userId, sourceType: 'loan_installment', sourceId: { in: old.map(item => item.id) } },
        })
        const oldByMonth = new Map(old.map(item => [utcMonthKey(item.statementMonth), item]))
        const flagByInstallment = new Map(flags.map(flag => [flag.sourceId, flag]))
        await tx.unpaidCharge.deleteMany({ where: { id: { in: flags.map(flag => flag.id) } } })
        await tx.cardInstallment.deleteMany({ where: { purchaseId } })

        const base = getStatementMonthForPurchase(loanDate, card.closingDay)
        const parts = splitIntoInstallments(amount, installments)
        for (let i = 0; i < installments; i++) {
          const statementMonth = addMonths(base, i)
          const previous = oldByMonth.get(localMonthKey(statementMonth))
          const created = await tx.cardInstallment.create({
            data: {
              userId: session.userId,
              cardId: loan.cardId,
              purchaseId,
              installmentNumber: i + 1,
              amount: new Decimal(parts[i].toString()),
              statementMonth,
              status: previous?.status ?? 'open',
            },
          })
          const flag = previous ? flagByInstallment.get(previous.id) : undefined
          if (flag) {
            await tx.unpaidCharge.create({
              data: { userId: session.userId, sourceType: 'loan_installment', sourceId: created.id, statementMonth: flag.statementMonth },
            })
          }
        }
      }

      await tx.cardPurchase.update({
        where: { id: purchaseId },
        data: {
          description: loanPurchaseDescription(borrowerName, description),
          amountTotal: new Decimal(amount.toString()),
          purchaseDate: loanDate,
          installments,
        },
      })
    }

    await tx.cardLoan.update({
      where: { id: loan.id },
      data: {
        borrowerName,
        description,
        amount: new Decimal(amount.toString()),
        loanDate,
        paidAmount: new Decimal(manualPaid.toString()),
      },
    })
  })

  revalidatePath(`/cards/${loan.cardId}`)
  revalidatePath('/people')
  revalidatePath('/')
}
