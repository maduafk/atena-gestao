'use server'

import { prisma } from '@/lib/db'
import { verifySession } from '@/lib/auth'
import { getMonthCharges } from '@/lib/actions/charges'
import { generateRecurringForMonth } from '@/lib/actions/recurring'
import { formatCurrency, parseStatementMonth, getClosingDate, getDueDate, formatStatementMonth, getCurrentStatementMonthForCard } from '@/lib/utils'
import DecimalJS from 'decimal.js'
import { runBalance, MonthFlow, BalanceResult } from '@/lib/month-balance'
import { getLoanBalances } from '@/lib/loan-balance'

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  pix: 'Pix', boleto: 'boleto', debito: 'débito', other: 'outro', auto: 'automático', 'auto-confirmed': 'automático',
}

export interface CardSummary {
  id: string
  name: string
  color: string
  statementTotal: string
  paidTotal: string
  openTotal: string
  closingDate: Date
  dueDate: Date
}

export interface DashboardData {
  totalCreditSpending: string
  totalPaidTowardsCards: string
  totalOpenOnCards: string
  totalDebitSpending: string
  totalIncome: string
  balance: string
  previousBalance: string  // Saldo acumulado dos meses anteriores
  accumulatedBalance: string  // Saldo total (anterior + atual)
  billFunding: string  // Dinheiro que entrou neste mês só para pagar fatura (sem receita anotada)
  cards: CardSummary[]
  recentActivity: ActivityItem[]
  // Loans data (only if enabled)
  loansEnabled: boolean
  loansSummary?: LoanBorrowerSummary[]
  totalLoaned?: string
  totalLoansPaid?: string
  totalLoansOwed?: string
  totalLoansThisMonth?: string  // Total de parcelas de empréstimos DESTE MÊS
}

export interface LoanBorrowerSummary {
  borrowerName: string
  monthAmount: string  // Valor das parcelas DESTE MÊS
  totalOwed: string    // Total ainda devido (todas as parcelas futuras)
  loanCount: number
  // Detalhes por cartão
  cardDetails?: LoanCardDetail[]
}

export interface LoanCardDetail {
  cardId: string
  cardName: string
  loanDescription: string
  totalAmount: string
  remainingAmount: string
  currentInstallment: number
  totalInstallments: number
  monthAmount: string
}

export interface ActivityItem {
  id: string
  type: 'purchase' | 'payment' | 'debit' | 'income'
  description: string
  amount: string
  date: Date
  cardName?: string
}

/**
 * Saldo até o fim do mês informado: dinheiro na conta menos o que falta pagar das faturas.
 * Fatura paga sem receita anotada para cobrir vira "entrou para pagar a fatura" (ver lib/month-balance).
 */
async function getBalance(userId: string, statementMonth: string): Promise<BalanceResult> {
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

export async function getDashboardData(statementMonth: string): Promise<DashboardData> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  await generateRecurringForMonth(statementMonth)

  const monthDate = parseStatementMonth(statementMonth)
  const nextMonth = new Date(monthDate)
  nextMonth.setMonth(nextMonth.getMonth() + 1)

  // Get all user's cards
  const cards = await prisma.card.findMany({
    where: { userId: session.userId },
  })

  // Calculate summaries for each card
  const cardSummaries: CardSummary[] = []
  let totalCreditSpending = new DecimalJS(0)
  let totalPaidTowardsCards = new DecimalJS(0)

  for (const card of cards) {
    // Get statement total for card
    const installmentsAgg = await prisma.cardInstallment.aggregate({
      where: {
        cardId: card.id,
        userId: session.userId,
        statementMonth: monthDate,
      },
      _sum: { amount: true },
    })

    // Get payments total for card
    const paymentsAgg = await prisma.cardPayment.aggregate({
      where: {
        cardId: card.id,
        userId: session.userId,
        statementMonth: monthDate,
      },
      _sum: { amount: true },
    })

    const statementTotal = new DecimalJS(installmentsAgg._sum.amount?.toString() || '0')
    const paidTotal = new DecimalJS(paymentsAgg._sum.amount?.toString() || '0')
    const openTotal = DecimalJS.max(statementTotal.minus(paidTotal), 0)

    totalCreditSpending = totalCreditSpending.plus(statementTotal)
    totalPaidTowardsCards = totalPaidTowardsCards.plus(paidTotal)

    cardSummaries.push({
      id: card.id,
      name: card.name,
      color: card.color,
      statementTotal: statementTotal.toString(),
      paidTotal: paidTotal.toString(),
      openTotal: openTotal.toString(),
      closingDate: getClosingDate(monthDate, card.closingDay),
      dueDate: getDueDate(monthDate, card.closingDay, card.dueDay),
    })
  }

  const totalOpenOnCards = DecimalJS.max(totalCreditSpending.minus(totalPaidTowardsCards), 0)

  // Get debit total
  const debitAgg = await prisma.debitTransaction.aggregate({
    where: {
      userId: session.userId,
      date: {
        gte: monthDate,
        lt: nextMonth,
      },
    },
    _sum: { amount: true },
  })
  const totalDebitSpending = new DecimalJS(debitAgg._sum.amount?.toString() || '0')

  // Get income total
  const incomeAgg = await prisma.incomeTransaction.aggregate({
    where: {
      userId: session.userId,
      date: {
        gte: monthDate,
        lt: nextMonth,
      },
    },
    _sum: { amount: true },
  })
  const totalIncome = new DecimalJS(incomeAgg._sum.amount?.toString() || '0')

  // Saldo: dinheiro menos o que falta pagar das faturas (o que foi pago sem receita conta como entrada para a fatura)
  const balanceResult = await getBalance(session.userId, statementMonth)
  const balance = balanceResult.month
  const previousBalance = balanceResult.previous
  const accumulatedBalance = balanceResult.total
  const billFunding = balanceResult.billFunding

  // Get recent activity (last 10 items)
  const recentActivity = await getRecentActivity(session.userId, 10)

  // Check if loans are enabled
  const userSettings = await prisma.userSettings.findUnique({
    where: { userId: session.userId },
  })
  const loansEnabled = userSettings?.enableLoans ?? false

  // Get loans data if enabled
  let loansSummary: LoanBorrowerSummary[] = []
  let totalLoaned = new DecimalJS(0)
  let totalLoansPaid = new DecimalJS(0)
  let totalLoansOwed = new DecimalJS(0)
  let totalLoansThisMonth = new DecimalJS(0)

  if (loansEnabled) {
    const everyLoan = await prisma.cardLoan.findMany({
      where: { userId: session.userId },
      include: {
        card: { select: { id: true, name: true } },
      },
    })
    // Parcelas de faturas que já passaram (sem "não pago") contam como pagas.
    const loanBalances = await getLoanBalances(session.userId, everyLoan)
    const allLoans = everyLoan
      .filter(loan => loanBalances.get(loan.id)!.status !== 'paid')
      .map(loan => ({ ...loan, paidAmount: loanBalances.get(loan.id)!.paid }))

    // Get loan-related installments for this month
    // First, get all purchases that are loans (description starts with [Empréstimo])
    const loanPurchases = await prisma.cardPurchase.findMany({
      where: {
        userId: session.userId,
        description: { startsWith: '[Empréstimo]' },
      },
      select: { id: true, description: true, installments: true, cardId: true },
    })

    // Get installments for this month from loan purchases
    const loanPurchaseIds = loanPurchases.map(p => p.id)
    const monthInstallments = await prisma.cardInstallment.findMany({
      where: {
        userId: session.userId,
        purchaseId: { in: loanPurchaseIds },
        statementMonth: monthDate,
      },
      include: { 
        purchase: true,
        card: { select: { id: true, name: true } },
      },
    })

    // Calculate month amounts by borrower name (extracted from description)
    const monthByBorrower: Record<string, DecimalJS> = {}
    // Track details by borrower and card
    const detailsByBorrower: Record<string, LoanCardDetail[]> = {}
    
    for (const inst of monthInstallments) {
      // Extract borrower name from description: "[Empréstimo] Nome: descrição"
      const match = inst.purchase.description.match(/\[Empréstimo\] ([^:]+):(.*)/)
      if (match) {
        const name = match[1].trim()
        const loanDesc = match[2]?.trim() || ''
        
        if (!monthByBorrower[name]) {
          monthByBorrower[name] = new DecimalJS(0)
          detailsByBorrower[name] = []
        }
        monthByBorrower[name] = monthByBorrower[name].plus(new DecimalJS(inst.amount.toString()))
        
        // Find corresponding loan for remaining amount
        const correspondingLoan = allLoans.find(l => 
          l.borrowerName === name && 
          l.cardId === inst.cardId &&
          l.description.toLowerCase().includes(loanDesc.toLowerCase().substring(0, 10))
        )
        
        // Check if we already have this card+description combo
        const existingDetail = detailsByBorrower[name].find(d => 
          d.cardId === inst.card.id && 
          d.loanDescription === loanDesc
        )
        
        if (!existingDetail) {
          detailsByBorrower[name].push({
            cardId: inst.card.id,
            cardName: inst.card.name,
            loanDescription: loanDesc,
            totalAmount: inst.purchase.amountTotal.toString(),
            remainingAmount: correspondingLoan 
              ? new DecimalJS(correspondingLoan.amount.toString()).minus(correspondingLoan.paidAmount.toString()).toString()
              : '0',
            currentInstallment: inst.installmentNumber,
            totalInstallments: inst.purchase.installments,
            monthAmount: inst.amount.toString(),
          })
        }
      }
      // Sum all month installments for totalLoansThisMonth
      totalLoansThisMonth = totalLoansThisMonth.plus(new DecimalJS(inst.amount.toString()))
    }

    // Calculate totals from loans
    const byBorrower: Record<string, { total: DecimalJS, paid: DecimalJS, count: number }> = {}
    
    for (const loan of allLoans) {
      const amount = new DecimalJS(loan.amount.toString())
      const paid = new DecimalJS(loan.paidAmount.toString())
      
      totalLoaned = totalLoaned.plus(amount)
      totalLoansPaid = totalLoansPaid.plus(paid)
      
      const name = loan.borrowerName
      if (!byBorrower[name]) {
        byBorrower[name] = { total: new DecimalJS(0), paid: new DecimalJS(0), count: 0 }
      }
      byBorrower[name].total = byBorrower[name].total.plus(amount)
      byBorrower[name].paid = byBorrower[name].paid.plus(paid)
      byBorrower[name].count++
    }

    totalLoansOwed = totalLoaned.minus(totalLoansPaid)

    loansSummary = Object.entries(byBorrower).map(([name, data]) => ({
      borrowerName: name,
      monthAmount: (monthByBorrower[name] || new DecimalJS(0)).toString(),
      totalOwed: data.total.minus(data.paid).toString(),
      loanCount: data.count,
      cardDetails: detailsByBorrower[name] || [],
    })).filter(b => Number(b.monthAmount) > 0 || Number(b.totalOwed) > 0)
      .sort((a, b) => Number(b.monthAmount) - Number(a.monthAmount))
  }

  return {
    totalCreditSpending: totalCreditSpending.toString(),
    totalPaidTowardsCards: totalPaidTowardsCards.toString(),
    totalOpenOnCards: totalOpenOnCards.toString(),
    totalDebitSpending: totalDebitSpending.toString(),
    totalIncome: totalIncome.toString(),
    balance: balance.toString(),
    previousBalance: previousBalance.toString(),
    accumulatedBalance: accumulatedBalance.toString(),
    billFunding: billFunding.toString(),
    cards: cardSummaries,
    recentActivity,
    loansEnabled,
    loansSummary: loansEnabled ? loansSummary : undefined,
    totalLoaned: loansEnabled ? totalLoaned.toString() : undefined,
    totalLoansPaid: loansEnabled ? totalLoansPaid.toString() : undefined,
    totalLoansOwed: loansEnabled ? totalLoansOwed.toString() : undefined,
    totalLoansThisMonth: loansEnabled ? totalLoansThisMonth.toString() : undefined,
  }
}

async function getRecentActivity(userId: string, limit: number): Promise<ActivityItem[]> {
  // Get recent purchases
  const purchases = await prisma.cardPurchase.findMany({
    where: { userId },
    include: { card: true },
    orderBy: { createdAt: 'desc' },
    take: limit,
  })

  // Get recent payments
  const payments = await prisma.cardPayment.findMany({
    where: { userId },
    include: { card: true },
    orderBy: { createdAt: 'desc' },
    take: limit,
  })

  // Get recent debit transactions
  const debits = await prisma.debitTransaction.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: limit,
  })

  // Get recent income transactions
  const incomes = await prisma.incomeTransaction.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: limit,
  })

  // Combine and sort
  const activities: ActivityItem[] = [
    ...purchases.map(p => ({
      id: p.id,
      type: 'purchase' as const,
      description: p.description,
      amount: p.amountTotal.toString(),
      date: p.createdAt,
      cardName: p.card.name,
    })),
    ...payments.map(p => ({
      id: p.id,
      type: 'payment' as const,
      description: `Pagamento - ${p.method}`,
      amount: p.amount.toString(),
      date: p.createdAt,
      cardName: p.card.name,
    })),
    ...debits.map(d => ({
      id: d.id,
      type: 'debit' as const,
      description: d.description,
      amount: d.amount.toString(),
      date: d.createdAt,
    })),
    ...incomes.map(i => ({
      id: i.id,
      type: 'income' as const,
      description: i.description,
      amount: i.amount.toString(),
      date: i.createdAt,
    })),
  ]

  // Sort by date desc and take limit
  return activities
    .sort((a, b) => b.date.getTime() - a.date.getTime())
    .slice(0, limit)
}

// Interface for detailed month data (for spreadsheet)
export interface MonthDetailRow {
  date: string
  type: 'Cartão de Crédito' | 'Débito' | 'Receita' | 'Pagamento Cartão' | 'Para pagar fatura'
  description: string
  category: string
  amount: number
  paidAmount?: number // pagamento de fatura: quanto foi pago (não soma em entrada nem saída)
  cardName?: string
}

export interface MonthDetailData {
  rows: MonthDetailRow[]
  summary: {
    totalIncome: number
    totalDebit: number
    totalCredit: number
    totalPayments: number
    billFunding: number  // entrou só para pagar fatura (sem receita anotada)
    openBills: number  // falta pagar das faturas até este mês
    balance: number
    previousBalance: number  // Saldo acumulado anterior
    accumulatedBalance: number  // Saldo total
  }
}

export async function getMonthDetailData(statementMonth: string): Promise<MonthDetailData> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const monthDate = parseStatementMonth(statementMonth)
  const nextMonth = new Date(monthDate)
  nextMonth.setMonth(nextMonth.getMonth() + 1)

  const rows: MonthDetailRow[] = []

  // Get all installments for this month (credit card spending)
  const installments = await prisma.cardInstallment.findMany({
    where: {
      userId: session.userId,
      statementMonth: monthDate,
    },
    include: {
      purchase: true,
      card: true,
    },
    orderBy: { purchase: { purchaseDate: 'asc' } },
  })

  for (const inst of installments) {
    rows.push({
      date: inst.purchase.purchaseDate.toISOString().split('T')[0],
      type: 'Cartão de Crédito',
      description: inst.purchase.installments > 1 
        ? `${inst.purchase.description} (${inst.installmentNumber}/${inst.purchase.installments})`
        : inst.purchase.description,
      category: inst.card.name,
      amount: -Number(inst.amount),
      cardName: inst.card.name,
    })
  }

  // Get debit transactions
  const debits = await prisma.debitTransaction.findMany({
    where: {
      userId: session.userId,
      date: {
        gte: monthDate,
        lt: nextMonth,
      },
    },
    orderBy: { date: 'asc' },
  })

  for (const debit of debits) {
    rows.push({
      date: debit.date.toISOString().split('T')[0],
      type: 'Débito',
      description: debit.description,
      category: 'Débito',
      amount: -Number(debit.amount),
    })
  }

  // Get income transactions
  const incomes = await prisma.incomeTransaction.findMany({
    where: {
      userId: session.userId,
      date: {
        gte: monthDate,
        lt: nextMonth,
      },
    },
    orderBy: { date: 'asc' },
  })

  for (const income of incomes) {
    rows.push({
      date: income.date.toISOString().split('T')[0],
      type: 'Receita',
      description: income.description,
      category: 'Receita',
      amount: Number(income.amount),
    })
  }

  // Get card payments
  const payments = await prisma.cardPayment.findMany({
    where: {
      userId: session.userId,
      statementMonth: monthDate,
    },
    include: { card: true },
    orderBy: { paymentDate: 'asc' },
  })

  // Pagamento de fatura não é entrada nem saída aqui: o gasto já entrou nas compras do cartão.
  // Fica na lista só para mostrar quanto foi pago e quando.
  for (const payment of payments) {
    rows.push({
      date: payment.paymentDate.toISOString().split('T')[0],
      type: 'Pagamento Cartão',
      description: `Fatura ${payment.card.name} paga: ${formatCurrency(payment.amount.toString())} (${PAYMENT_METHOD_LABELS[payment.method] || payment.method})`,
      category: payment.card.name,
      amount: 0,
      paidAmount: Number(payment.amount),
      cardName: payment.card.name,
    })
  }

  // Sort all rows by date
  rows.sort((a, b) => a.date.localeCompare(b.date))

  // Calculate summary
  const totalIncome = rows
    .filter(r => r.type === 'Receita')
    .reduce((sum, r) => sum + r.amount, 0)

  const totalDebit = rows
    .filter(r => r.type === 'Débito')
    .reduce((sum, r) => sum + Math.abs(r.amount), 0)

  const totalCredit = rows
    .filter(r => r.type === 'Cartão de Crédito')
    .reduce((sum, r) => sum + Math.abs(r.amount), 0)

  const totalPayments = payments.reduce((sum, payment) => sum + Number(payment.amount), 0)

  // Saldo: dinheiro menos o que falta pagar das faturas. O que foi pago sem receita para cobrir
  // vira uma entrada "para pagar a fatura", para ficar claro por onde o dinheiro passou.
  const balanceResult = await getBalance(session.userId, statementMonth)
  const billFunding = balanceResult.billFunding.toNumber()
  if (billFunding > 0) {
    const lastPayment = payments[payments.length - 1]
    rows.push({
      date: (lastPayment?.paymentDate ?? monthDate).toISOString().split('T')[0],
      type: 'Para pagar fatura',
      description: 'Dinheiro que entrou para pagar a fatura (sem receita anotada)',
      category: 'Para fatura',
      amount: billFunding,
    })
    rows.sort((a, b) => a.date.localeCompare(b.date))
  }

  return {
    rows,
    summary: {
      totalIncome,
      totalDebit,
      totalCredit,
      totalPayments,
      billFunding,
      openBills: balanceResult.openBills.toNumber(),
      balance: balanceResult.month.toNumber(),
      previousBalance: balanceResult.previous.toNumber(),
      accumulatedBalance: balanceResult.total.toNumber(),
    },
  }
}

/**
 * Get the recommended statement month for the dashboard
 * Based on the user's cards closing days - uses the most common closing day
 * or falls back to day 15 if no cards
 */
export async function getRecommendedStatementMonth(): Promise<string> {
  const session = await verifySession()
  if (!session) {
    // Fallback to current month
    return formatStatementMonth(new Date())
  }

  const cards = await prisma.card.findMany({
    where: { userId: session.userId },
    select: { closingDay: true },
  })

  if (cards.length === 0) {
    // No cards, use current month
    return formatStatementMonth(new Date())
  }

  // Use the closing day of the first card (or average/most common if you prefer)
  const closingDay = cards[0].closingDay
  const statementMonth = getCurrentStatementMonthForCard(closingDay)
  
  return formatStatementMonth(statementMonth)
}

export interface PersonBillRow {
  description: string
  origin: string
  installment: string
  amount: string
  note: string
}

export interface PersonBillData {
  borrowerName: string
  statementMonth: string
  generatedAt: string
  rows: PersonBillRow[]
  totalMes: string
}

/**
 * Cobrança do mês de uma pessoa: parcelas que vencem no mês
 * mais parcelas antigas marcadas como não pagas.
 */
export async function exportLoansByBorrower(borrowerName: string, statementMonth: string): Promise<PersonBillData> {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')

  const charges = await getMonthCharges(statementMonth)
  const personCharges = charges.filter(charge => charge.personName.toLowerCase() === borrowerName.toLowerCase())

  let totalMes = new DecimalJS(0)
  const rows: PersonBillRow[] = personCharges.map(charge => {
    totalMes = totalMes.plus(charge.amount)
    return {
      description: charge.description,
      origin: charge.origin,
      installment: charge.installmentLabel,
      amount: new DecimalJS(charge.amount).toFixed(2),
      note: charge.carried ? `Não pago de ${charge.originLabel}` : 'Deste mês',
    }
  })

  return {
    borrowerName,
    statementMonth,
    generatedAt: new Date().toLocaleDateString('pt-BR'),
    rows,
    totalMes: totalMes.toFixed(2),
  }
}
