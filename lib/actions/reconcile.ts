'use server'

import { prisma } from '@/lib/db'
import { verifySession } from '@/lib/auth'
import { formatStatementMonth, parseStatementMonth } from '@/lib/utils'
import { validateUUID } from '@/lib/security'
import type { LoanLine } from '@/lib/reconcile'

export interface BillLoansResult {
  cardName: string
  statementMonth: string
  loans: LoanLine[]
  people: string[] // todo mundo que já pegou o cartão emprestado, para marcar linhas na mão
}

function parseLoanDescription(description: string) {
  const match = description.match(/^\[Empréstimo\] ([^:]+):(.*)$/)
  if (!match) return { personName: 'Sem nome', detail: description.replace(/^\[Empréstimo\]\s*/, '') }
  return { personName: match[1].trim(), detail: match[2]?.trim() || 'Empréstimo' }
}

/** Parcelas de empréstimo registradas na fatura de um cartão em um mês. Só leitura. */
export async function getBillLoans(cardId: string, statementMonth: string): Promise<BillLoansResult> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  if (!validateUUID(cardId).valid) throw new Error('Cartão inválido')
  if (!/^\d{4}-\d{2}$/.test(statementMonth)) throw new Error('Mês inválido')

  const card = await prisma.card.findFirst({ where: { id: cardId, userId: session.userId }, select: { name: true } })
  if (!card) throw new Error('Cartão não encontrado')

  const monthDate = parseStatementMonth(statementMonth)
  const [installments, borrowers] = await Promise.all([
    prisma.cardInstallment.findMany({
      where: {
        userId: session.userId,
        cardId,
        statementMonth: monthDate,
        purchase: { description: { startsWith: '[Empréstimo]' } },
      },
      include: { purchase: { select: { description: true, purchaseDate: true, installments: true } } },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.cardLoan.findMany({ where: { userId: session.userId }, select: { borrowerName: true }, distinct: ['borrowerName'] }),
  ])

  const loans: LoanLine[] = installments.map(inst => {
    const parsed = parseLoanDescription(inst.purchase.description)
    return {
      id: inst.id,
      personName: parsed.personName,
      description: parsed.detail,
      amount: Number(inst.amount),
      purchaseDate: inst.purchase.purchaseDate.toISOString().slice(0, 10),
      installmentNumber: inst.installmentNumber,
      installments: inst.purchase.installments,
    }
  })

  const people = new Map<string, string>()
  for (const name of [...loans.map(item => item.personName), ...borrowers.map(item => item.borrowerName)]) {
    const clean = name.trim()
    if (clean && !people.has(clean.toLowerCase())) people.set(clean.toLowerCase(), clean)
  }

  return {
    cardName: card.name,
    statementMonth: formatStatementMonth(monthDate),
    loans,
    people: Array.from(people.values()).sort((a, b) => a.localeCompare(b, 'pt-BR')),
  }
}
