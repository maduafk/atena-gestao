import DecimalJS from 'decimal.js'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { getCurrentStatementMonthForCard } from '@/lib/utils'

// Quanto cada pessoa ainda deve de cada empréstimo.
// Parcelas de faturas que já passaram e que ninguém marcou como "não pago" contam como pagas:
// só falta o que está na fatura atual e nas próximas, mais o que foi marcado como não pago.
// Pagamentos registrados à mão também valem: vale o que disser que falta menos.

export type LoanStatus = 'pending' | 'partial' | 'paid'

export interface LoanBalance {
  paid: DecimalJS
  remaining: DecimalJS
  status: LoanStatus
  purchaseId: string | null
  installments: number
  installmentsPassed: number
}

type Db = Prisma.TransactionClient | typeof prisma

interface LoanLike {
  id: string
  cardId: string
  borrowerName: string
  description: string
  amount: Prisma.Decimal | DecimalJS | string
  paidAmount: Prisma.Decimal | DecimalJS | string
  loanDate: Date
}

const monthKey = (date: Date) => `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
const localMonthKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
const dayKey = (date: Date) => date.toISOString().slice(0, 10)

export function loanPurchaseDescription(borrowerName: string, description: string) {
  return `[Empréstimo] ${borrowerName}: ${description}`
}

/** Liga cada empréstimo à compra que ele criou no cartão (não há chave entre os dois). */
export async function matchLoanPurchases(db: Db, userId: string, loans: LoanLike[]) {
  const purchases = await db.cardPurchase.findMany({
    where: { userId, description: { startsWith: '[Empréstimo]' } },
    select: { id: true, cardId: true, description: true, purchaseDate: true, amountTotal: true },
  })
  const used = new Set<string>()
  const result = new Map<string, string>()
  // Primeiro os que batem até no valor, depois os que só batem na descrição e na data.
  for (const strict of [true, false]) {
    for (const loan of loans) {
      if (result.has(loan.id)) continue
      const text = loanPurchaseDescription(loan.borrowerName, loan.description)
      const match = purchases.find(purchase =>
        !used.has(purchase.id) &&
        purchase.cardId === loan.cardId &&
        purchase.description === text &&
        dayKey(purchase.purchaseDate) === dayKey(loan.loanDate) &&
        (!strict || new DecimalJS(purchase.amountTotal.toString()).equals(loan.amount.toString()))
      )
      if (match) {
        used.add(match.id)
        result.set(loan.id, match.id)
      }
    }
  }
  return result
}

export async function getLoanBalances(userId: string, loans: LoanLike[], db: Db = prisma): Promise<Map<string, LoanBalance>> {
  const balances = new Map<string, LoanBalance>()
  if (loans.length === 0) return balances

  const purchaseByLoan = await matchLoanPurchases(db, userId, loans)
  const purchaseIds = Array.from(purchaseByLoan.values())
  const [installments, flags, cards] = await Promise.all([
    db.cardInstallment.findMany({
      where: { userId, purchaseId: { in: purchaseIds } },
      select: { id: true, purchaseId: true, amount: true, statementMonth: true },
    }),
    db.unpaidCharge.findMany({ where: { userId, sourceType: 'loan_installment' }, select: { sourceId: true } }),
    db.card.findMany({ where: { userId }, select: { id: true, closingDay: true } }),
  ])
  const unpaid = new Set(flags.map(flag => flag.sourceId))
  const currentByCard = new Map(cards.map(card => [card.id, localMonthKey(getCurrentStatementMonthForCard(card.closingDay))]))

  for (const loan of loans) {
    const amount = new DecimalJS(loan.amount.toString())
    const manualPaid = new DecimalJS(loan.paidAmount.toString())
    let remaining = DecimalJS.max(amount.minus(manualPaid), 0)
    const purchaseId = purchaseByLoan.get(loan.id) ?? null
    let total = 0
    let passed = 0

    if (purchaseId) {
      const current = currentByCard.get(loan.cardId) ?? localMonthKey(new Date())
      const own = installments.filter(item => item.purchaseId === purchaseId)
      total = own.length
      let scheduled = new DecimalJS(0)
      for (const item of own) {
        const isPast = monthKey(item.statementMonth) < current
        if (isPast) passed++
        if (!isPast || unpaid.has(item.id)) scheduled = scheduled.plus(item.amount.toString())
      }
      remaining = DecimalJS.min(remaining, scheduled)
    }

    const paid = amount.minus(remaining)
    balances.set(loan.id, {
      paid,
      remaining,
      status: remaining.lessThan(0.01) ? 'paid' : paid.greaterThan(0) ? 'partial' : 'pending',
      purchaseId,
      installments: total,
      installmentsPassed: passed,
    })
  }
  return balances
}
