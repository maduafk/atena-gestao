'use server'

import { prisma } from '@/lib/db'
import { verifySession } from '@/lib/auth'
import { revalidatePath } from 'next/cache'
import { Decimal } from '@prisma/client/runtime/library'
import { MAX_CARDS, cardDesign } from '@/lib/card-designs'

export interface CardData {
  id: string
  name: string
  creditLimit: string
  closingDay: number
  dueDay: number
  color: string
  design: number | null
  createdAt: Date
}

export async function getCards(): Promise<CardData[]> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const cards = await prisma.card.findMany({
    where: { userId: session.userId },
    orderBy: { createdAt: 'desc' },
  })

  return cards.map(card => ({
    ...card,
    creditLimit: card.creditLimit.toString(),
    color: card.color || '#1a1a1a',
  }))
}

export async function getCard(id: string): Promise<CardData | null> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const card = await prisma.card.findFirst({
    where: { id, userId: session.userId },
  })

  if (!card) return null

  return {
    ...card,
    creditLimit: card.creditLimit.toString(),
    color: card.color || '#1a1a1a',
  }
}

export interface CreateCardInput {
  name: string
  creditLimit: string
  closingDay: number
  dueDay: number
  color?: string
  design?: number | null
}

/** O modelo precisa existir e não estar em outro cartão da pessoa. */
async function checkDesign(userId: string, design: number, exceptCardId?: string) {
  const chosen = cardDesign(design)
  if (!chosen) throw new Error('Escolha um dos modelos de cartão')
  const other = await prisma.card.findFirst({
    where: { userId, design, ...(exceptCardId ? { NOT: { id: exceptCardId } } : {}) },
    select: { name: true },
  })
  if (other) throw new Error(`Esse modelo já está no cartão ${other.name}. Escolha outro.`)
  return chosen
}

export async function createCard(data: CreateCardInput) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  if (!data.name || !data.creditLimit) {
    throw new Error('Nome e limite são obrigatórios')
  }

  if (data.closingDay < 1 || data.closingDay > 28) {
    throw new Error('Dia de fechamento deve ser entre 1 e 28')
  }

  if (data.dueDay < 1 || data.dueDay > 28) {
    throw new Error('Dia de vencimento deve ser entre 1 e 28')
  }

  // Um cartão por modelo: no máximo tantos cartões quanto modelos.
  const count = await prisma.card.count({ where: { userId: session.userId } })
  if (count >= MAX_CARDS) throw new Error(`Dá para ter no máximo ${MAX_CARDS} cartões`)
  if (!data.design) throw new Error('Escolha o modelo do cartão')
  const design = await checkDesign(session.userId, data.design)

  const card = await prisma.card.create({
    data: {
      userId: session.userId,
      name: data.name,
      creditLimit: new Decimal(data.creditLimit),
      closingDay: data.closingDay,
      dueDay: data.dueDay,
      color: design.color,
      design: design.id,
    },
  })

  revalidatePath('/cards')
  // Só dados simples voltam para a tela (o Decimal do limite vira texto).
  return { id: card.id, name: card.name, creditLimit: card.creditLimit.toString(), closingDay: card.closingDay, dueDay: card.dueDay, color: card.color || '#1a1a1a', design: card.design }
}

export async function updateCard(id: string, data: CreateCardInput) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const card = await prisma.card.findFirst({
    where: { id, userId: session.userId },
  })

  if (!card) throw new Error('Cartão não encontrado')

  if (!data.name || !data.creditLimit) throw new Error('Nome e limite são obrigatórios')
  if (data.closingDay < 1 || data.closingDay > 28) throw new Error('Dia de fechamento deve ser entre 1 e 28')
  if (data.dueDay < 1 || data.dueDay > 28) throw new Error('Dia de vencimento deve ser entre 1 e 28')
  // Cartão antigo sem modelo pode continuar sem; escolhendo um, a cor vem dele.
  const design = data.design ? await checkDesign(session.userId, data.design, id) : null

  await prisma.card.update({
    where: { id },
    data: {
      name: data.name,
      creditLimit: new Decimal(data.creditLimit),
      closingDay: data.closingDay,
      dueDay: data.dueDay,
      ...(design ? { color: design.color, design: design.id } : {}),
    },
  })

  revalidatePath('/cards')
  revalidatePath(`/cards/${id}`)
}

export async function deleteCard(id: string) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const card = await prisma.card.findFirst({
    where: { id, userId: session.userId },
  })

  if (!card) throw new Error('Cartão não encontrado')

  await prisma.card.delete({ where: { id } })

  revalidatePath('/cards')
}
