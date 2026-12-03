import { prisma } from '@/lib/db'
import { Decimal } from '@prisma/client/runtime/library'
import DecimalJS from 'decimal.js'
import { allocatePayment } from '@/lib/payment-allocation'
import { AUTO_PAYMENT_METHOD } from '@/lib/autopay-constants'
import { addMonths, formatStatementMonth, getDueDate, getStatementMonthForPurchase, parseStatementMonth } from '@/lib/utils'
import { descriptionKey } from '@/lib/categorize'

// Rotinas que o site roda ao abrir as telas (faturas vencidas, contas fixas, assinaturas).
// Não são server actions: recebem o userId de quem já foi conferido (sessão do site ou conta ligada ao Telegram).

function localMonth(date: Date) {
  // Datas do banco (DATE) chegam como meia-noite UTC
  return new Date(date.getUTCFullYear(), date.getUTCMonth(), 1)
}

function monthKey(date: Date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

function startOfToday() {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate())
}

function toKey(date: Date) {
  return date.toISOString().slice(0, 10)
}

function chargeDate(month: Date, billingDay: number) {
  const lastDay = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  return new Date(month.getFullYear(), month.getMonth(), Math.min(billingDay, lastDay))
}

/** Marca como pagas as faturas cujo vencimento já passou. Pode rodar várias vezes: não duplica. */
export async function syncAutoPaidStatementsFor(userId: string) {

  const settings = await prisma.userSettings.findUnique({ where: { userId }, select: { autoPayStatements: true } })
  if (settings && !settings.autoPayStatements) return

  const groups = await prisma.cardInstallment.groupBy({
    by: ['cardId', 'statementMonth'],
    where: { userId, status: 'open' },
  })
  if (groups.length === 0) return

  const [cards, skips] = await Promise.all([
    prisma.card.findMany({ where: { userId }, select: { id: true, closingDay: true, dueDay: true } }),
    prisma.statementAutopaySkip.findMany({ where: { userId }, select: { cardId: true, statementMonth: true } }),
  ])
  const cardById = new Map(cards.map(card => [card.id, card]))
  const skipped = new Set(skips.map(skip => `${skip.cardId}:${monthKey(skip.statementMonth)}`))
  const today = startOfToday()

  for (const group of groups) {
    const card = cardById.get(group.cardId)
    if (!card || skipped.has(`${group.cardId}:${monthKey(group.statementMonth)}`)) continue
    const dueDate = getDueDate(localMonth(group.statementMonth), card.closingDay, card.dueDay)
    if (dueDate >= today) continue // ainda não venceu (o dia do vencimento conta como em dia)

    await prisma.$transaction(async (tx) => {
      // Uma fatura por vez: se duas telas abrirem juntas, só uma cria o pagamento.
      await tx.$queryRaw`SELECT 1 AS ok FROM (SELECT pg_advisory_xact_lock(hashtext(${`autopay:${group.cardId}`}))) AS lock`

      const skip = await tx.statementAutopaySkip.findUnique({
        where: { cardId_statementMonth: { cardId: group.cardId, statementMonth: group.statementMonth } },
      })
      if (skip) return

      const [installmentsAgg, paymentsAgg] = await Promise.all([
        tx.cardInstallment.aggregate({ where: { userId, cardId: group.cardId, statementMonth: group.statementMonth }, _sum: { amount: true } }),
        tx.cardPayment.aggregate({ where: { userId, cardId: group.cardId, statementMonth: group.statementMonth }, _sum: { amount: true } }),
      ])
      const open = new DecimalJS(installmentsAgg._sum.amount?.toString() || '0').minus(paymentsAgg._sum.amount?.toString() || '0')
      if (open.lessThan(0.01)) return

      const payment = await tx.cardPayment.create({
        data: {
          userId,
          cardId: group.cardId,
          statementMonth: group.statementMonth,
          paymentDate: dueDate,
          amount: new Decimal(open.toFixed(2)),
          method: AUTO_PAYMENT_METHOD,
          note: 'Marcada como paga automaticamente depois do vencimento',
        },
      })
      await allocatePayment(tx, { userId, cardId: group.cardId, statementMonth: group.statementMonth, paymentId: payment.id, amount: open })
    })
  }
}

export async function generateRecurringFor(userId: string, statementMonth: string) {

  const monthDate = parseStatementMonth(statementMonth)
  const nextMonth = new Date(monthDate)
  nextMonth.setMonth(nextMonth.getMonth() + 1)

  const rules = await prisma.recurringTransaction.findMany({
    where: { userId: userId, active: true },
  })

  for (const rule of rules) {
    const startKey = rule.createdAt.toISOString().slice(0, 7)
    if (statementMonth < startKey) continue

    const day = Math.min(rule.dayOfMonth, 28)
    const date = new Date(monthDate.getFullYear(), monthDate.getMonth(), day)

    if (rule.kind === 'debit') {
      const existing = await prisma.debitTransaction.findFirst({
        where: {
          userId: userId,
          recurringId: rule.id,
          date: { gte: monthDate, lt: nextMonth },
        },
      })
      if (existing) continue
      await prisma.debitTransaction.create({
        data: {
          userId: userId,
          description: rule.description,
          category: rule.category,
          amount: rule.amount,
          date,
          recurringId: rule.id,
        },
      })
    } else {
      const existing = await prisma.incomeTransaction.findFirst({
        where: {
          userId: userId,
          recurringId: rule.id,
          date: { gte: monthDate, lt: nextMonth },
        },
      })
      if (existing) continue
      await prisma.incomeTransaction.create({
        data: {
          userId: userId,
          description: rule.description,
          category: rule.category,
          amount: rule.amount,
          date,
          recurringId: rule.id,
        },
      })
    }
  }
}

/** Lança a cobrança de cada assinatura ativa até o mês atual (ver syncSubscriptions). */
export async function syncSubscriptionsFor(userId: string) {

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
