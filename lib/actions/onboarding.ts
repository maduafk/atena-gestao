'use server'

import { prisma } from '@/lib/db'
import { verifySession } from '@/lib/auth'

export interface OnboardingStatus {
  hasCard: boolean
  importedBill: boolean
  importedAccount: boolean
  hasSubscription: boolean
}

/** O que já foi feito para começar com tudo anotado. */
export async function getOnboardingStatus(): Promise<OnboardingStatus> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  const userId = session.userId

  const [cards, bill, debit, income, subscriptions] = await Promise.all([
    prisma.card.count({ where: { userId } }),
    prisma.cardPurchase.count({ where: { userId, externalId: { not: null } } }),
    prisma.debitTransaction.count({ where: { userId, externalId: { not: null } } }),
    prisma.incomeTransaction.count({ where: { userId, externalId: { not: null } } }),
    prisma.subscription.count({ where: { userId } }),
  ])

  return {
    hasCard: cards > 0,
    importedBill: bill > 0,
    importedAccount: debit + income > 0,
    hasSubscription: subscriptions > 0,
  }
}
