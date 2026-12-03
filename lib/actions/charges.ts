'use server'

import { prisma } from '@/lib/db'
import { verifySession } from '@/lib/auth'
import { formatMonthDisplay, parseStatementMonth } from '@/lib/utils'
import { revalidatePath } from 'next/cache'
import { monthChargesFor, MonthCharge, ChargeSourceType } from '@/lib/charges-data'

export type { ChargeSourceType, MonthCharge } from '@/lib/charges-data'

export async function getMonthCharges(statementMonth: string): Promise<MonthCharge[]> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  return monthChargesFor(session.userId, statementMonth)
}

export async function toggleUnpaidCharge(input: {
  sourceType: ChargeSourceType
  sourceId: string
  statementMonth: string
}) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  if (input.sourceType === 'loan_installment') {
    const installment = await prisma.cardInstallment.findFirst({
      where: { id: input.sourceId, userId: session.userId },
    })
    if (!installment) throw new Error('Parcela não encontrada')
  } else {
    const installment = await prisma.receivableInstallment.findFirst({
      where: { id: input.sourceId, userId: session.userId },
    })
    if (!installment) throw new Error('Parcela não encontrada')
  }

  const existing = await prisma.unpaidCharge.findUnique({
    where: {
      userId_sourceType_sourceId: {
        userId: session.userId,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
      },
    },
  })

  if (existing) {
    await prisma.unpaidCharge.delete({ where: { id: existing.id } })
  } else {
    await prisma.unpaidCharge.create({
      data: {
        userId: session.userId,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        statementMonth: parseStatementMonth(input.statementMonth),
      },
    })
  }

  revalidatePath('/')
}
