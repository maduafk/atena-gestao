import { prisma } from '@/lib/db'
import { Decimal } from '@prisma/client/runtime/library'
import DecimalJS from 'decimal.js'
import { keyToUtc, utcToKey } from '@/lib/brazil-time'

// Cofrinhos. Não são server actions: só chamar com o userId de quem já foi conferido.

export const GOAL_EMOJIS = ['🐷', '✈️', '🏖️', '🏠', '🚗', '🏍️', '📱', '💻', '🎮', '🎸', '💍', '👶', '🎓', '🎁', '🐱', '🚨']

export interface GoalMove {
  id: string
  amount: string
  date: string
}

export interface GoalView {
  id: string
  name: string
  emoji: string
  target: string | null
  deadline: string | null
  saved: string
  percent: number | null // 0 a 100
  perMonth: string | null // quanto guardar por mês para chegar até a data
  moves: GoalMove[] // os últimos
}

/** Meses que sobram para guardar, contando este. */
function monthsLeft(today: string, deadline: string) {
  const [ty, tm] = today.split('-').map(Number)
  const [dy, dm] = deadline.split('-').map(Number)
  return Math.max((dy - ty) * 12 + (dm - tm) + 1, 1)
}

export async function goalsFor(userId: string, today: string): Promise<GoalView[]> {
  const goals = await prisma.savingsGoal.findMany({
    where: { userId },
    include: { moves: { orderBy: [{ date: 'desc' }, { createdAt: 'desc' }] } },
    orderBy: { createdAt: 'asc' },
  })
  return goals.map(goal => {
    const saved = goal.moves.reduce((sum, move) => sum.plus(move.amount.toString()), new DecimalJS(0))
    const target = goal.target ? new DecimalJS(goal.target.toString()) : null
    const deadline = goal.deadline ? utcToKey(goal.deadline) : null
    const missing = target ? DecimalJS.max(target.minus(saved), 0) : null
    return {
      id: goal.id,
      name: goal.name,
      emoji: goal.emoji,
      target: target ? target.toFixed(2) : null,
      deadline,
      saved: saved.toFixed(2),
      percent: target ? Math.max(0, Math.min(100, Math.floor(saved.div(target).times(100).toNumber()))) : null,
      perMonth: missing && deadline && missing.greaterThan(0) && deadline >= today
        ? missing.div(monthsLeft(today, deadline)).toDecimalPlaces(2, DecimalJS.ROUND_UP).toFixed(2)
        : null,
      moves: goal.moves.slice(0, 8).map(move => ({ id: move.id, amount: move.amount.toString(), date: utcToKey(move.date) })),
    }
  })
}

/** Tudo que está guardado nos cofrinhos. */
export async function savedTotalFor(userId: string) {
  const total = await prisma.savingsMove.aggregate({ where: { userId }, _sum: { amount: true } })
  return new DecimalJS(total._sum.amount?.toString() || 0)
}

/** Guarda (valor positivo) ou tira (negativo). Não deixa tirar mais do que tem. */
export async function moveSavingsFor(userId: string, goalId: string, amount: DecimalJS, date: string) {
  if (!amount.isFinite() || amount.isZero() || amount.abs().greaterThan(999_999_999)) throw new Error('Valor inválido')
  return prisma.$transaction(async tx => {
    // Um movimento por vez no mesmo cofrinho: dois "tirar" juntos não deixam ele negativo.
    await tx.$queryRaw`SELECT 1 AS ok FROM (SELECT pg_advisory_xact_lock(hashtext(${`cofrinho:${goalId}`}))) AS lock`
    const goal = await tx.savingsGoal.findFirst({ where: { id: goalId, userId }, select: { id: true } })
    if (!goal) throw new Error('Cofrinho não encontrado')
    if (amount.isNegative()) {
      const total = await tx.savingsMove.aggregate({ where: { goalId, userId }, _sum: { amount: true } })
      if (new DecimalJS(total._sum.amount?.toString() || 0).plus(amount).isNegative()) throw new Error('Não tem tudo isso no cofrinho')
    }
    return tx.savingsMove.create({ data: { userId, goalId, amount: new Decimal(amount.toFixed(2)), date: keyToUtc(date) } })
  })
}

/** Apaga um movimento (desfazer), sem deixar o cofrinho negativo. */
export async function deleteSavingsMoveFor(userId: string, moveId: string, since?: Date) {
  return prisma.$transaction(async tx => {
    const move = await tx.savingsMove.findFirst({ where: { id: moveId, userId, ...(since ? { createdAt: { gte: since } } : {}) } })
    if (!move) return false
    await tx.$queryRaw`SELECT 1 AS ok FROM (SELECT pg_advisory_xact_lock(hashtext(${`cofrinho:${move.goalId}`}))) AS lock`
    const total = await tx.savingsMove.aggregate({ where: { goalId: move.goalId, userId }, _sum: { amount: true } })
    if (new DecimalJS(total._sum.amount?.toString() || 0).minus(move.amount.toString()).isNegative()) {
      throw new Error('Esse dinheiro já foi tirado do cofrinho')
    }
    const removed = await tx.savingsMove.deleteMany({ where: { id: moveId, userId } })
    return removed.count > 0
  })
}
