'use server'

import { prisma } from '@/lib/db'
import { verifySession } from '@/lib/auth'
import { revalidatePath } from 'next/cache'
import { Decimal } from '@prisma/client/runtime/library'
import DecimalJS from 'decimal.js'
import { addMonths, formatStatementMonth, getStatementMonthForPurchase, parseLocalDate, parseStatementMonth } from '@/lib/utils'
import { descriptionKey } from '@/lib/categorize'
import { sanitizeDescription, validateUUID } from '@/lib/security'

export interface SubscriptionData {
  id: string
  name: string
  amount: string
  category: string
  cardId: string | null
  cardName: string | null // null = débito; 'Cartão removido' se o cartão sumiu
  billingDay: number
  startMonth: string // YYYY-MM
  canceledAt: string | null // YYYY-MM-DD
  note: string | null
  chargedCount: number // quantas cobranças já foram lançadas
  chargedTotal: string
  lastCharge: string | null // YYYY-MM-DD
}

export interface SubscriptionSuggestion {
  name: string
  amount: string
  cardId: string | null
  cardName: string | null
  billingDay: number
  months: number
}

function toKey(date: Date) {
  return date.toISOString().slice(0, 10)
}

function chargeDate(month: Date, billingDay: number) {
  const lastDay = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  return new Date(month.getFullYear(), month.getMonth(), Math.min(billingDay, lastDay))
}

/**
 * Lança a cobrança de cada assinatura ativa, de mês em mês, até o mês atual.
 * Não duplica: se já existe a cobrança daquele mês (gerada aqui ou lançada à mão com o mesmo nome e valor),
 * só liga ela à assinatura.
 */
export async function syncSubscriptions() {
  const session = await verifySession()
  if (!session) return
  const userId = session.userId

  const subscriptions = await prisma.subscription.findMany({ where: { userId } })
  if (subscriptions.length === 0) return

  const today = new Date()
  const currentMonth = new Date(today.getFullYear(), today.getMonth(), 1)
  const cards = await prisma.card.findMany({ where: { userId }, select: { id: true, closingDay: true } })
  const cardById = new Map(cards.map(card => [card.id, card]))

  const earliest = subscriptions.reduce((min, sub) => (sub.startMonth < min ? sub.startMonth : min), currentMonth)
  const rangeStart = new Date(earliest.getUTCFullYear(), earliest.getUTCMonth(), 1)
  const rangeEnd = addMonths(currentMonth, 1)

  const [purchases, debits] = await Promise.all([
    prisma.cardPurchase.findMany({
      where: { userId, purchaseDate: { gte: rangeStart, lt: rangeEnd }, installments: 1 },
      select: { id: true, cardId: true, description: true, amountTotal: true, purchaseDate: true, subscriptionId: true },
    }),
    prisma.debitTransaction.findMany({
      where: { userId, date: { gte: rangeStart, lt: rangeEnd } },
      select: { id: true, description: true, amount: true, date: true, subscriptionId: true },
    }),
  ])

  for (const sub of subscriptions) {
    const card = sub.cardId ? cardById.get(sub.cardId) : null
    if (sub.cardId && !card) continue // cartão foi apagado

    const subKey = descriptionKey(sub.name)
    let month = new Date(sub.startMonth.getUTCFullYear(), sub.startMonth.getUTCMonth(), 1)
    let guard = 0
    while (month <= currentMonth && guard++ < 60) {
      const date = chargeDate(month, sub.billingDay)
      const monthKey = formatStatementMonth(month)
      if (sub.canceledAt && toKey(date) > toKey(sub.canceledAt)) break

      if (card) {
        const sameMonth = purchases.filter(item => item.cardId === card.id && toKey(item.purchaseDate).slice(0, 7) === monthKey)
        const already = sameMonth.find(item => item.subscriptionId === sub.id)
        if (!already) {
          const manual = sameMonth.find(item =>
            !item.subscriptionId &&
            descriptionKey(item.description) === subKey &&
            new DecimalJS(item.amountTotal.toString()).equals(sub.amount.toString())
          )
          if (manual) {
            await prisma.cardPurchase.update({ where: { id: manual.id }, data: { subscriptionId: sub.id } })
            manual.subscriptionId = sub.id
          } else {
            const statementMonth = getStatementMonthForPurchase(date, card.closingDay)
            const currentStatement = getStatementMonthForPurchase(today, card.closingDay)
            const created = await prisma.cardPurchase.create({
              data: {
                userId,
                cardId: card.id,
                description: sub.name,
                category: sub.category,
                amountTotal: sub.amount,
                purchaseDate: date,
                installments: 1,
                subscriptionId: sub.id,
                cardInstallments: {
                  create: {
                    userId,
                    cardId: card.id,
                    installmentNumber: 1,
                    amount: sub.amount,
                    statementMonth,
                    status: statementMonth < currentStatement ? 'paid' : 'open',
                  },
                },
              },
            })
            purchases.push({ id: created.id, cardId: card.id, description: sub.name, amountTotal: sub.amount, purchaseDate: date, subscriptionId: sub.id })
          }
        }
      } else {
        const sameMonth = debits.filter(item => toKey(item.date).slice(0, 7) === monthKey)
        const already = sameMonth.find(item => item.subscriptionId === sub.id)
        if (!already) {
          const manual = sameMonth.find(item =>
            !item.subscriptionId &&
            descriptionKey(item.description) === subKey &&
            new DecimalJS(item.amount.toString()).equals(sub.amount.toString())
          )
          if (manual) {
            await prisma.debitTransaction.update({ where: { id: manual.id }, data: { subscriptionId: sub.id } })
            manual.subscriptionId = sub.id
          } else {
            const created = await prisma.debitTransaction.create({
              data: { userId, description: sub.name, category: sub.category, amount: sub.amount, date, subscriptionId: sub.id },
            })
            debits.push({ id: created.id, description: sub.name, amount: sub.amount, date, subscriptionId: sub.id })
          }
        }
      }
      month = addMonths(month, 1)
    }
  }
}

export async function getSubscriptions(): Promise<{ subscriptions: SubscriptionData[]; suggestions: SubscriptionSuggestion[] }> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  const userId = session.userId

  await syncSubscriptions()

  const since = addMonths(new Date(new Date().getFullYear(), new Date().getMonth(), 1), -3)
  const [subscriptions, cards, purchases, debits, recentPurchases] = await Promise.all([
    prisma.subscription.findMany({ where: { userId }, orderBy: [{ canceledAt: 'desc' }, { name: 'asc' }] }),
    prisma.card.findMany({ where: { userId }, select: { id: true, name: true } }),
    prisma.cardPurchase.findMany({ where: { userId, subscriptionId: { not: null } }, select: { subscriptionId: true, amountTotal: true, purchaseDate: true } }),
    prisma.debitTransaction.findMany({ where: { userId, subscriptionId: { not: null } }, select: { subscriptionId: true, amount: true, date: true } }),
    prisma.cardPurchase.findMany({
      where: { userId, subscriptionId: null, installments: 1, purchaseDate: { gte: since }, category: 'Assinaturas' },
      select: { description: true, amountTotal: true, purchaseDate: true, cardId: true },
    }),
  ])
  const cardName = new Map(cards.map(card => [card.id, card.name]))

  const charges = new Map<string, { count: number; total: DecimalJS; last: Date | null }>()
  for (const item of [
    ...purchases.map(p => ({ id: p.subscriptionId!, amount: p.amountTotal.toString(), date: p.purchaseDate })),
    ...debits.map(d => ({ id: d.subscriptionId!, amount: d.amount.toString(), date: d.date })),
  ]) {
    const entry = charges.get(item.id) || { count: 0, total: new DecimalJS(0), last: null }
    entry.count++
    entry.total = entry.total.plus(item.amount)
    if (!entry.last || item.date > entry.last) entry.last = item.date
    charges.set(item.id, entry)
  }

  // Sugestões: compras com categoria Assinaturas que ainda não viraram assinatura.
  const existingKeys = new Set(subscriptions.map(sub => descriptionKey(sub.name)))
  const grouped = new Map<string, { name: string; amount: string; cardId: string; days: number[]; months: Set<string> }>()
  for (const item of recentPurchases) {
    const key = descriptionKey(item.description)
    if (!key || existingKeys.has(key) || item.description.startsWith('[Empréstimo]')) continue
    const entry = grouped.get(key) || { name: item.description, amount: item.amountTotal.toString(), cardId: item.cardId, days: [], months: new Set<string>() }
    entry.days.push(item.purchaseDate.getUTCDate())
    entry.months.add(toKey(item.purchaseDate).slice(0, 7))
    entry.amount = item.amountTotal.toString()
    grouped.set(key, entry)
  }

  return {
    subscriptions: subscriptions.map(sub => {
      const entry = charges.get(sub.id)
      return {
        id: sub.id,
        name: sub.name,
        amount: sub.amount.toString(),
        category: sub.category,
        cardId: sub.cardId,
        cardName: sub.cardId ? cardName.get(sub.cardId) ?? 'Cartão removido' : null,
        billingDay: sub.billingDay,
        startMonth: formatStatementMonth(new Date(sub.startMonth.getUTCFullYear(), sub.startMonth.getUTCMonth(), 1)),
        canceledAt: sub.canceledAt ? toKey(sub.canceledAt) : null,
        note: sub.note,
        chargedCount: entry?.count ?? 0,
        chargedTotal: (entry?.total ?? new DecimalJS(0)).toFixed(2),
        lastCharge: entry?.last ? toKey(entry.last) : null,
      }
    }),
    suggestions: Array.from(grouped.values())
      .map(entry => ({
        name: entry.name,
        amount: entry.amount,
        cardId: entry.cardId,
        cardName: cardName.get(entry.cardId) ?? null,
        billingDay: Math.min(28, Math.max(1, Math.round(entry.days.reduce((a, b) => a + b, 0) / entry.days.length))),
        months: entry.months.size,
      }))
      .sort((a, b) => b.months - a.months || Number(b.amount) - Number(a.amount))
      .slice(0, 8),
  }
}

export interface SubscriptionInput {
  name: string
  amount: string
  category?: string
  cardId: string | null
  billingDay: number
  startMonth: string
  note?: string
}

async function validateInput(userId: string, input: SubscriptionInput) {
  const name = sanitizeDescription(input.name).slice(0, 100)
  if (name.length < 2) throw new Error('Nome muito curto')
  const amount = new DecimalJS(String(input.amount || '0').replace(',', '.'))
  if (!amount.isFinite() || amount.lessThanOrEqualTo(0) || amount.greaterThan(100_000)) throw new Error('Valor inválido')
  const billingDay = Number(input.billingDay)
  if (!Number.isInteger(billingDay) || billingDay < 1 || billingDay > 31) throw new Error('Dia da cobrança deve ser de 1 a 31')
  if (!/^\d{4}-\d{2}$/.test(input.startMonth)) throw new Error('Mês de início inválido')
  let cardId: string | null = null
  if (input.cardId) {
    if (!validateUUID(input.cardId).valid) throw new Error('Cartão inválido')
    const card = await prisma.card.findFirst({ where: { id: input.cardId, userId } })
    if (!card) throw new Error('Cartão não encontrado')
    cardId = card.id
  }
  return {
    name,
    amount: new Decimal(amount.toFixed(2)),
    category: sanitizeDescription(input.category || 'Assinaturas').slice(0, 60) || 'Assinaturas',
    cardId,
    billingDay,
    startMonth: parseStatementMonth(input.startMonth),
    note: input.note ? sanitizeDescription(input.note).slice(0, 200) : null,
  }
}

function revalidateAll() {
  revalidatePath('/subscriptions')
  revalidatePath('/')
  revalidatePath('/cards')
  revalidatePath('/debit')
}

export async function createSubscription(input: SubscriptionInput) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  const data = await validateInput(session.userId, input)
  await prisma.subscription.create({ data: { userId: session.userId, ...data } })
  await syncSubscriptions()
  revalidateAll()
}

/** Muda os dados. Cobranças já lançadas ficam como estão; as próximas usam o valor novo. */
export async function updateSubscription(id: string, input: SubscriptionInput) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  const existing = await prisma.subscription.findFirst({ where: { id, userId: session.userId } })
  if (!existing) throw new Error('Assinatura não encontrada')
  const data = await validateInput(session.userId, input)
  await prisma.subscription.update({ where: { id }, data })
  await syncSubscriptions()
  revalidateAll()
}

/**
 * Registra o cancelamento. Cobranças com data depois do cancelamento que ainda não foram pagas são removidas.
 */
export async function cancelSubscription(id: string, canceledAt: string) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(canceledAt)) throw new Error('Data inválida')
  const existing = await prisma.subscription.findFirst({ where: { id, userId: session.userId } })
  if (!existing) throw new Error('Assinatura não encontrada')
  const date = parseLocalDate(canceledAt)

  await prisma.subscription.update({ where: { id }, data: { canceledAt: date } })

  const after = await prisma.cardPurchase.findMany({
    where: { userId: session.userId, subscriptionId: id, purchaseDate: { gt: date } },
    include: { cardInstallments: { select: { status: true } } },
  })
  const removable = after.filter(purchase => purchase.cardInstallments.every(inst => inst.status !== 'paid')).map(purchase => purchase.id)
  if (removable.length > 0) await prisma.cardPurchase.deleteMany({ where: { id: { in: removable } } })
  await prisma.debitTransaction.deleteMany({ where: { userId: session.userId, subscriptionId: id, date: { gt: date } } })

  revalidateAll()
}

export async function reactivateSubscription(id: string) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  const existing = await prisma.subscription.findFirst({ where: { id, userId: session.userId } })
  if (!existing) throw new Error('Assinatura não encontrada')
  // Volta a cobrar a partir do mês atual, sem lançar os meses em que ficou cancelada.
  const now = new Date()
  const currentMonth = new Date(now.getFullYear(), now.getMonth(), 1)
  await prisma.subscription.update({
    where: { id },
    data: { canceledAt: null, startMonth: existing.startMonth > currentMonth ? existing.startMonth : currentMonth },
  })
  await syncSubscriptions()
  revalidateAll()
}

/** Apaga a assinatura. As cobranças já lançadas continuam nas faturas, só deixam de estar ligadas. */
export async function deleteSubscription(id: string) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  const existing = await prisma.subscription.findFirst({ where: { id, userId: session.userId } })
  if (!existing) throw new Error('Assinatura não encontrada')
  await prisma.cardPurchase.updateMany({ where: { userId: session.userId, subscriptionId: id }, data: { subscriptionId: null } })
  await prisma.debitTransaction.updateMany({ where: { userId: session.userId, subscriptionId: id }, data: { subscriptionId: null } })
  await prisma.subscription.delete({ where: { id } })
  revalidateAll()
}
