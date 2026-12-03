'use server'

import { prisma } from '@/lib/db'
import { verifySession } from '@/lib/auth'
import { revalidatePath } from 'next/cache'
import { Decimal } from '@prisma/client/runtime/library'
import DecimalJS from 'decimal.js'
import { peopleOverviewFor, PersonOverview, ARCHIVED, isArchived, baseFrequency, key } from '@/lib/people-data'
import { addMonths, getClosingDate, parseLocalDate, parseStatementMonth } from '@/lib/utils'
import { buildWeeklyPlan, WeeklyPlan } from '@/lib/weekly'
import { getLoanBalances } from '@/lib/loan-balance'
import { sanitizeDescription } from '@/lib/security'

export type { PersonPaymentData, PersonOverview } from '@/lib/people-data'

/** Todas as pessoas que te devem algo, com a cobrança do mês e o plano de pagamento. */
export async function getPeopleOverview(statementMonth: string): Promise<PersonOverview[]> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  return peopleOverviewFor(session.userId, statementMonth)
}

/** Tira da lista de cobranças quem não deve mais nada. Pagamentos e empréstimos antigos continuam guardados. */
export async function archivePerson(input: { personName: string }) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  const userId = session.userId
  const personName = sanitizeDescription(input.personName).slice(0, 100)
  if (personName.length < 2) throw new Error('Nome inválido')

  const [loans, receivables, plans] = await Promise.all([
    prisma.cardLoan.findMany({ where: { userId } }),
    prisma.receivable.findMany({ where: { userId, status: { not: 'paid' } } }),
    prisma.personPaymentPlan.findMany({ where: { userId } }),
  ])
  const personLoans = loans.filter(loan => key(loan.borrowerName) === key(personName))
  const balances = await getLoanBalances(userId, personLoans)
  const owed = [
    ...personLoans.map(loan => balances.get(loan.id)!.remaining),
    ...receivables.filter(item => key(item.personName) === key(personName)).map(item => new DecimalJS(item.amountTotal.toString()).minus(item.paidAmount.toString())),
  ].reduce((sum, value) => sum.plus(value), new DecimalJS(0))
  if (owed.greaterThan(0.009)) throw new Error('Essa pessoa ainda deve algo. Quite antes de tirar da lista.')

  const match = plans.find(plan => key(plan.personName) === key(personName))
  if (match) {
    if (!isArchived(match.frequency)) {
      await prisma.personPaymentPlan.update({ where: { id: match.id }, data: { frequency: ARCHIVED + baseFrequency(match.frequency) } })
    }
  } else {
    await prisma.personPaymentPlan.create({ data: { userId, personName, frequency: ARCHIVED + 'monthly', weekday: 3 } })
  }

  revalidatePath('/people')
  revalidatePath('/')
}

/** Nomes tirados da lista, para poder trazer de volta. */
export async function getArchivedPeople(): Promise<string[]> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  const plans = await prisma.personPaymentPlan.findMany({ where: { userId: session.userId }, orderBy: { personName: 'asc' } })
  return plans.filter(plan => isArchived(plan.frequency)).map(plan => plan.personName)
}

/** Traz a pessoa de volta para a lista, como pagava antes. */
export async function restorePerson(input: { personName: string }) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  const plans = await prisma.personPaymentPlan.findMany({ where: { userId: session.userId } })
  const match = plans.find(plan => key(plan.personName) === key(input.personName))
  if (match && isArchived(match.frequency)) {
    await prisma.personPaymentPlan.update({ where: { id: match.id }, data: { frequency: baseFrequency(match.frequency) } })
  }
  revalidatePath('/people')
  revalidatePath('/')
}

export async function savePersonPlan(input: { personName: string; frequency: 'monthly' | 'weekly'; weekday: number }) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const personName = sanitizeDescription(input.personName).slice(0, 100)
  if (personName.length < 2) throw new Error('Nome inválido')
  const frequency = input.frequency === 'weekly' ? 'weekly' : 'monthly'
  const weekday = Number.isInteger(input.weekday) && input.weekday >= 0 && input.weekday <= 6 ? input.weekday : 3

  const existing = await prisma.personPaymentPlan.findMany({ where: { userId: session.userId } })
  const match = existing.find(plan => key(plan.personName) === key(personName))

  if (match) {
    await prisma.personPaymentPlan.update({ where: { id: match.id }, data: { frequency, weekday } })
  } else {
    await prisma.personPaymentPlan.create({ data: { userId: session.userId, personName, frequency, weekday } })
  }

  revalidatePath('/people')
  revalidatePath('/')
}

export async function addPersonPayment(input: {
  personName: string
  statementMonth: string
  amount: string
  paymentDate: string
  note?: string
}) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const personName = sanitizeDescription(input.personName).slice(0, 100)
  if (personName.length < 2) throw new Error('Nome inválido')
  if (!/^\d{4}-\d{2}$/.test(input.statementMonth)) throw new Error('Mês inválido')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.paymentDate)) throw new Error('Data inválida')

  const amount = new DecimalJS(String(input.amount || '0').replace(',', '.'))
  if (!amount.isFinite() || amount.lessThanOrEqualTo(0)) throw new Error('Valor deve ser maior que zero')
  if (amount.greaterThan(1_000_000)) throw new Error('Valor muito alto')

  await prisma.personPayment.create({
    data: {
      userId: session.userId,
      personName,
      statementMonth: parseStatementMonth(input.statementMonth),
      paymentDate: parseLocalDate(input.paymentDate),
      amount: new Decimal(amount.toFixed(2)),
      note: input.note ? sanitizeDescription(input.note).slice(0, 200) : null,
    },
  })

  revalidatePath('/people')
  revalidatePath('/')
}

/** Registra de uma vez os pagamentos de semanas que já passaram (ex.: quartas pagas antes de usar o plano). */
export async function addPastWeekPayments(input: {
  personName: string
  statementMonth: string
  weeks: { date: string; amount: string }[]
}) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const personName = sanitizeDescription(input.personName).slice(0, 100)
  if (personName.length < 2) throw new Error('Nome inválido')
  if (!/^\d{4}-\d{2}$/.test(input.statementMonth)) throw new Error('Mês inválido')
  if (!Array.isArray(input.weeks) || input.weeks.length === 0 || input.weeks.length > 6) throw new Error('Semanas inválidas')

  const data = input.weeks.map(week => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(week.date)) throw new Error('Data inválida')
    const amount = new DecimalJS(String(week.amount || '0').replace(',', '.'))
    if (!amount.isFinite() || amount.lessThanOrEqualTo(0) || amount.greaterThan(1_000_000)) throw new Error('Valor inválido')
    return {
      userId: session.userId,
      personName,
      statementMonth: parseStatementMonth(input.statementMonth),
      paymentDate: parseLocalDate(week.date),
      amount: new Decimal(amount.toFixed(2)),
      note: 'semana anterior',
    }
  })

  await prisma.personPayment.createMany({ data })
  revalidatePath('/people')
  revalidatePath('/')
}

export async function deletePersonPayment(id: string) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const payment = await prisma.personPayment.findFirst({ where: { id, userId: session.userId } })
  if (!payment) throw new Error('Pagamento não encontrado')

  await prisma.personPayment.delete({ where: { id } })
  revalidatePath('/people')
  revalidatePath('/')
}
