'use server'

import { revalidatePath } from 'next/cache'
import { Decimal } from '@prisma/client/runtime/library'
import DecimalJS from 'decimal.js'
import { prisma } from '@/lib/db'
import { verifySession } from '@/lib/auth'
import { sanitizeDescription, validateUUID } from '@/lib/security'
import { brazilToday, keyToUtc } from '@/lib/brazil-time'
import { deleteSavingsMoveFor, GOAL_EMOJIS, goalsFor, moveSavingsFor } from '@/lib/goals-data'

async function requireUser() {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  return session.userId
}

// Erros voltam como texto: em produção o Next esconde a mensagem de um throw.
type Result = { error?: string }

function refresh() {
  revalidatePath('/')
  revalidatePath('/account/goals')
}

function positive(value: string) {
  try {
    const amount = new DecimalJS(value).toDecimalPlaces(2)
    return amount.isFinite() && amount.greaterThan(0) && amount.lessThan(1_000_000_000) ? amount : null
  } catch {
    return null
  }
}

export async function getGoals() {
  return goalsFor(await requireUser(), brazilToday())
}

export interface GoalInput {
  name: string
  emoji: string
  target: string
  deadline: string
}

export async function saveGoal(id: string | null, input: GoalInput): Promise<Result> {
  const userId = await requireUser()
  const name = sanitizeDescription(input.name).slice(0, 40)
  if (!name) return { error: 'Dê um nome para o cofrinho' }
  const target = input.target ? positive(input.target) : null
  if (input.target && !target) return { error: 'A meta precisa ser maior que zero' }
  if (input.deadline && (!/^\d{4}-\d{2}-\d{2}$/.test(input.deadline) || isNaN(keyToUtc(input.deadline).getTime()))) return { error: 'Data inválida' }
  const data = {
    name,
    emoji: GOAL_EMOJIS.includes(input.emoji) ? input.emoji : GOAL_EMOJIS[0],
    target: target ? new Decimal(target.toFixed(2)) : null,
    deadline: input.deadline ? keyToUtc(input.deadline) : null,
  }
  if (id) {
    if (!validateUUID(id).valid) return { error: 'Cofrinho não encontrado' }
    const updated = await prisma.savingsGoal.updateMany({ where: { id, userId }, data })
    if (updated.count === 0) return { error: 'Cofrinho não encontrado' }
  } else {
    if (await prisma.savingsGoal.count({ where: { userId } }) >= 30) return { error: 'Dá para ter até 30 cofrinhos' }
    await prisma.savingsGoal.create({ data: { ...data, userId } })
  }
  refresh()
  return {}
}

export async function moveSavings(goalId: string, direction: 'in' | 'out', value: string): Promise<Result> {
  const userId = await requireUser()
  const amount = positive(value)
  if (!amount) return { error: 'O valor precisa ser maior que zero' }
  if (!validateUUID(goalId).valid) return { error: 'Cofrinho não encontrado' }
  try {
    await moveSavingsFor(userId, goalId, direction === 'out' ? amount.negated() : amount, brazilToday())
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Não foi possível salvar' }
  }
  refresh()
  return {}
}

export async function deleteSavingsMove(id: string): Promise<Result> {
  const userId = await requireUser()
  if (!validateUUID(id).valid) return { error: 'Movimento não encontrado' }
  try {
    await deleteSavingsMoveFor(userId, id)
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Não foi possível desfazer' }
  }
  refresh()
  return {}
}

export async function deleteGoal(id: string): Promise<Result> {
  const userId = await requireUser()
  if (!validateUUID(id).valid) return { error: 'Cofrinho não encontrado' }
  await prisma.savingsGoal.deleteMany({ where: { id, userId } })
  refresh()
  return {}
}
