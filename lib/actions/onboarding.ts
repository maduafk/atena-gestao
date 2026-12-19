'use server'

import { prisma } from '@/lib/db'
import { CREDIT_CARDS } from '@/lib/card-kind'
import { verifySession } from '@/lib/auth'

export interface OnboardingStatus {
  hasCard: boolean
  importedBill: boolean
  importedAccount: boolean
  hasSubscription: boolean
  hasEntries: boolean // algo na conta (débito ou receita)
  hasFixed: boolean // conta ou entrada fixa
  hasGoal: boolean
}

/** O que já foi feito para começar com tudo anotado. */
export async function getOnboardingStatus(): Promise<OnboardingStatus> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  const userId = session.userId

  const [cards, bill, debit, income, subscriptions, anyDebit, anyIncome, fixed, goals] = await Promise.all([
    prisma.card.count({ where: { userId, ...CREDIT_CARDS } }),
    prisma.cardPurchase.count({ where: { userId, externalId: { not: null } } }),
    prisma.debitTransaction.count({ where: { userId, externalId: { not: null } } }),
    prisma.incomeTransaction.count({ where: { userId, externalId: { not: null } } }),
    prisma.subscription.count({ where: { userId } }),
    prisma.debitTransaction.count({ where: { userId } }),
    prisma.incomeTransaction.count({ where: { userId } }),
    prisma.recurringTransaction.count({ where: { userId, active: true } }),
    prisma.savingsGoal.count({ where: { userId } }),
  ])

  return {
    hasCard: cards > 0,
    importedBill: bill > 0,
    importedAccount: debit + income > 0,
    hasSubscription: subscriptions > 0,
    hasEntries: anyDebit + anyIncome > 0,
    hasFixed: fixed > 0,
    hasGoal: goals > 0,
  }
}
