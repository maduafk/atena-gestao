'use server'

import { verifySession } from '@/lib/auth'
import { validateUUID } from '@/lib/security'
import { accountSummaryFor, cardBillsFor, cardDebitsFor } from '@/lib/home-data'

const MONTH = /^\d{4}-\d{2}$/

async function requireUser() {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  return session.userId
}

export async function getAccountSummary(month: string) {
  const userId = await requireUser()
  if (!MONTH.test(month)) throw new Error('Mês inválido')
  return accountSummaryFor(userId, month)
}

export async function getCardBills(month: string | null) {
  const userId = await requireUser()
  if (month && !MONTH.test(month)) throw new Error('Mês inválido')
  return cardBillsFor(userId, month)
}

export async function getCardDebits(cardId: string, month: string) {
  const userId = await requireUser()
  if (!MONTH.test(month) || !validateUUID(cardId).valid) throw new Error('Cartão inválido')
  return cardDebitsFor(userId, cardId, month)
}
