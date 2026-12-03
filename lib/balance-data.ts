import { prisma } from '@/lib/db'
import DecimalJS from 'decimal.js'
import { parseStatementMonth } from '@/lib/utils'
import { runBalance, MonthFlow, BalanceResult } from '@/lib/month-balance'

// Não é server action: só chamar com o userId de quem já foi conferido.

/**
 * Saldo até o fim do mês informado: dinheiro na conta menos o que falta pagar das faturas.
 * Fatura paga sem receita anotada para cobrir vira "entrou para pagar a fatura" (ver lib/month-balance).
 */
export async function getBalanceFor(userId: string, statementMonth: string): Promise<BalanceResult> {
  const nextMonth = parseStatementMonth(statementMonth)
  nextMonth.setMonth(nextMonth.getMonth() + 1)

  const [incomes, debits, payments, installments] = await Promise.all([
    prisma.incomeTransaction.findMany({ where: { userId, date: { lt: nextMonth } }, select: { date: true, amount: true } }),
    prisma.debitTransaction.findMany({ where: { userId, date: { lt: nextMonth } }, select: { date: true, amount: true } }),
    prisma.cardPayment.groupBy({ by: ['cardId', 'statementMonth'], where: { userId, statementMonth: { lt: nextMonth } }, _sum: { amount: true } }),
    prisma.cardInstallment.groupBy({ by: ['cardId', 'statementMonth'], where: { userId, statementMonth: { lt: nextMonth } }, _sum: { amount: true } }),
  ])

  const key = (date: Date) => `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
  const flows = new Map<string, MonthFlow>()
  const flowFor = (k: string) => {
    let flow = flows.get(k)
    if (!flow) {
      flow = { key: k, income: new DecimalJS(0), debit: new DecimalJS(0), payments: new DecimalJS(0), open: new DecimalJS(0) }
      flows.set(k, flow)
    }
    return flow
  }

  for (const income of incomes) {
    const flow = flowFor(key(income.date))
    flow.income = flow.income.plus(income.amount.toString())
  }
  for (const debit of debits) {
    const flow = flowFor(key(debit.date))
    flow.debit = flow.debit.plus(debit.amount.toString())
  }
  const paidByStatement = new Map<string, DecimalJS>()
  for (const payment of payments) {
    const amount = new DecimalJS(payment._sum.amount?.toString() || '0')
    const flow = flowFor(key(payment.statementMonth))
    flow.payments = flow.payments.plus(amount)
    paidByStatement.set(`${payment.cardId}:${key(payment.statementMonth)}`, amount)
  }
  for (const group of installments) {
    const k = key(group.statementMonth)
    const total = new DecimalJS(group._sum.amount?.toString() || '0')
    const paid = paidByStatement.get(`${group.cardId}:${k}`) || new DecimalJS(0)
    const flow = flowFor(k)
    flow.open = flow.open.plus(DecimalJS.max(total.minus(paid), 0))
  }

  return runBalance(Array.from(flows.values()), statementMonth)
}
