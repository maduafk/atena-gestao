'use server'

import { revalidatePath } from 'next/cache'
import { Decimal } from '@prisma/client/runtime/library'
import DecimalJS from 'decimal.js'
import { prisma } from '@/lib/db'
import { verifySession } from '@/lib/auth'
import { sanitizeDescription } from '@/lib/security'
import { categoryLimitsFor, limitsMapFor } from '@/lib/category-data'

async function requireUser() {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  return session.userId
}

export async function getCategoryLimits(month: string) {
  return categoryLimitsFor(await requireUser(), month)
}

export async function getLimitsMap() {
  return limitsMapFor(await requireUser())
}

/** Valor vazio tira o limite. */
export async function saveCategoryLimit(category: string, value: string): Promise<{ error?: string }> {
  const userId = await requireUser()
  const name = sanitizeDescription(category).slice(0, 60)
  if (!name) return { error: 'Escolha a categoria' }
  if (!value) {
    await prisma.categoryLimit.deleteMany({ where: { userId, category: name } })
  } else {
    let amount: DecimalJS
    try {
      amount = new DecimalJS(value).toDecimalPlaces(2)
    } catch {
      return { error: 'Valor inválido' }
    }
    if (!amount.isFinite() || amount.lessThanOrEqualTo(0) || amount.greaterThan(999_999_999)) return { error: 'O limite precisa ser maior que zero' }
    await prisma.categoryLimit.upsert({
      where: { userId_category: { userId, category: name } },
      update: { amount: new Decimal(amount.toFixed(2)) },
      create: { userId, category: name, amount: new Decimal(amount.toFixed(2)) },
    })
  }
  revalidatePath('/')
  revalidatePath('/account/limits')
  return {}
}
