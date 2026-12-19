'use server'

import { revalidatePath } from 'next/cache'
import { Decimal } from '@prisma/client/runtime/library'
import DecimalJS from 'decimal.js'
import { prisma } from '@/lib/db'
import { verifySession } from '@/lib/auth'
import { brazilToday, keyToUtc } from '@/lib/brazil-time'
import { BALANCE_ADJUSTMENT, cashNowFor, dayPlanFor, spendingCalendarFor } from '@/lib/plan-data'
import { generateRecurringFor } from '@/lib/sync-data'

async function requireUser() {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  return session.userId
}

export async function getDayPlan() {
  const userId = await requireUser()
  const today = brazilToday()
  await generateRecurringFor(userId, today.slice(0, 7))
  return dayPlanFor(userId, today)
}

export async function getSpendingCalendar(month: string) {
  const userId = await requireUser()
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('Mês inválido')
  return spendingCalendarFor(userId, month)
}

/** Iguala o saldo ao do banco: lança a diferença como entrada ou saída de hoje. */
export async function adjustBalance(amount: string): Promise<{ error?: string }> {
  const userId = await requireUser()
  let wanted: DecimalJS
  try {
    wanted = new DecimalJS(amount)
  } catch {
    return { error: 'Valor inválido' }
  }
  if (!wanted.isFinite() || wanted.abs().greaterThan(999_999_999)) return { error: 'Valor inválido' }

  const today = brazilToday()
  await generateRecurringFor(userId, today.slice(0, 7))
  const { cash, billFunding } = await cashNowFor(userId, today)
  let diff = wanted.minus(cash).toDecimalPlaces(2)
  if (diff.isZero()) return {}
  // Fatura paga sem receita anotada: a entrada nova primeiro cobre a fatura, só depois aumenta o saldo.
  if (diff.isPositive()) diff = diff.plus(billFunding).toDecimalPlaces(2)

  const data = { userId, description: BALANCE_ADJUSTMENT, category: 'Outros', amount: new Decimal(diff.abs().toFixed(2)), date: keyToUtc(today) }
  if (diff.isPositive()) await prisma.incomeTransaction.create({ data })
  else await prisma.debitTransaction.create({ data })
  revalidatePath('/')
  revalidatePath('/account')
  return {}
}
