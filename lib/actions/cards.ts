'use server'

import { prisma } from '@/lib/db'
import { CardKind, DEBIT_CARDS, toCardKind } from '@/lib/card-kind'
import { brazilToday, keyToUtc, monthEndKey } from '@/lib/brazil-time'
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
  kind: CardKind
  createdAt: Date
  debitMonth?: string // gasto no débito neste mês (só na lista de cartões)
}

export async function getCards(): Promise<CardData[]> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const cards = await prisma.card.findMany({
    where: { userId: session.userId },
    orderBy: { createdAt: 'desc' },
  })

  const month = brazilToday().slice(0, 7)
  const debits = await prisma.debitTransaction.groupBy({
    by: ['cardId'],
    where: { userId: session.userId, cardId: { not: null }, date: { gte: keyToUtc(`${month}-01`), lte: keyToUtc(monthEndKey(month)) } },
    _sum: { amount: true },
  })

  return cards.map(card => ({
    ...card,
    kind: toCardKind(card.kind),
    creditLimit: card.creditLimit.toString(),
    color: card.color || '#1a1a1a',
    debitMonth: debits.find(item => item.cardId === card.id)?._sum.amount?.toString() || '0',
  }))
}

/** Só os cartões com fatura (importar, conferir, assinaturas). */
export async function getCreditCards(): Promise<CardData[]> {
  return (await getCards()).filter(card => card.kind !== 'debit')
}

/** Cartões que passam no débito, para escolher em qual foi o gasto. */
export async function getDebitCards(): Promise<{ id: string; name: string }[]> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  return prisma.card.findMany({ where: { userId: session.userId, ...DEBIT_CARDS }, select: { id: true, name: true }, orderBy: { createdAt: 'asc' } })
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
    kind: toCardKind(card.kind),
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
  kind?: CardKind
}

/** Confere os campos. Cartão só de débito não tem limite nem fatura: os campos de fatura ficam com um valor neutro. */
function cardFields(data: CreateCardInput) {
  const kind = toCardKind(data.kind)
  const name = String(data.name || '').trim().slice(0, 60)
  if (!name) throw new Error('Dê um nome para o cartão')
  if (kind === 'debit') return { kind, name, creditLimit: new Decimal(0), closingDay: 1, dueDay: 10 }
  if (!data.creditLimit) throw new Error('Nome e limite são obrigatórios')
  if (!(data.closingDay >= 1 && data.closingDay <= 28)) throw new Error('Dia de fechamento deve ser entre 1 e 28')
  if (!(data.dueDay >= 1 && data.dueDay <= 28)) throw new Error('Dia de vencimento deve ser entre 1 e 28')
  return { kind, name, creditLimit: new Decimal(data.creditLimit), closingDay: data.closingDay, dueDay: data.dueDay }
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

/** Em produção o Next esconde a mensagem de um throw: o que a pessoa precisa ler volta como texto. */
function messageOf(error: unknown) {
  return error instanceof Error ? error.message : 'Não foi possível salvar o cartão'
}

export async function createCard(data: CreateCardInput): Promise<{ error?: string; card?: Awaited<ReturnType<typeof insertCard>> }> {
  try {
    return { card: await insertCard(data) }
  } catch (error) {
    return { error: messageOf(error) }
  }
}

async function insertCard(data: CreateCardInput) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const fields = cardFields(data)

  // Um cartão por modelo: no máximo tantos cartões quanto modelos.
  const count = await prisma.card.count({ where: { userId: session.userId } })
  if (count >= MAX_CARDS) throw new Error(`Dá para ter no máximo ${MAX_CARDS} cartões`)
  if (!data.design) throw new Error('Escolha o modelo do cartão')
  const design = await checkDesign(session.userId, data.design)

  const card = await prisma.card.create({
    data: {
      userId: session.userId,
      ...fields,
      color: design.color,
      design: design.id,
    },
  })

  revalidatePath('/cards')
  // Só dados simples voltam para a tela (o Decimal do limite vira texto).
  return { id: card.id, name: card.name, creditLimit: card.creditLimit.toString(), closingDay: card.closingDay, dueDay: card.dueDay, color: card.color || '#1a1a1a', design: card.design }
}

export async function updateCard(id: string, data: CreateCardInput): Promise<{ error?: string }> {
  try {
    await saveCard(id, data)
    return {}
  } catch (error) {
    return { error: messageOf(error) }
  }
}

async function saveCard(id: string, data: CreateCardInput) {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const card = await prisma.card.findFirst({
    where: { id, userId: session.userId },
  })

  if (!card) throw new Error('Cartão não encontrado')

  const fields = cardFields({ ...data, kind: data.kind ?? toCardKind(card.kind) })
  if (fields.kind === 'debit' && card.kind !== 'debit') {
    // Virar só débito esconderia a fatura: não deixa perder o que já está lançado no crédito.
    const [purchases, loans, payments] = await Promise.all([
      prisma.cardPurchase.count({ where: { cardId: id } }),
      prisma.cardLoan.count({ where: { cardId: id } }),
      prisma.cardPayment.count({ where: { cardId: id } }),
    ])
    const subscriptions = await prisma.subscription.count({ where: { cardId: id, userId: session.userId } })
    if (purchases + loans + payments + subscriptions > 0) throw new Error('Esse cartão já tem compras no crédito. Escolha "Os dois" para usar o débito sem perder a fatura.')
  }
  // Cartão antigo sem modelo pode continuar sem; escolhendo um, a cor vem dele.
  const design = data.design ? await checkDesign(session.userId, data.design, id) : null

  await prisma.card.update({
    where: { id },
    data: {
      ...fields,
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
