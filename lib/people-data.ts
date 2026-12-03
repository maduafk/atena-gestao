import { prisma } from '@/lib/db'
import DecimalJS from 'decimal.js'
import { monthChargesFor, MonthCharge } from '@/lib/charges-data'
import { addMonths, getClosingDate, parseStatementMonth } from '@/lib/utils'
import { buildWeeklyPlan, WeeklyPlan } from '@/lib/weekly'
import { getLoanBalances } from '@/lib/loan-balance'

// Não é server action: só chamar depois de checar a sessão (ou um vínculo aceito).

export interface PersonPaymentData {
  id: string
  amount: string
  paymentDate: string
  note: string | null
}

export interface PersonOverview {
  personName: string
  frequency: 'monthly' | 'weekly'
  weekday: number
  charges: MonthCharge[]
  monthTotal: string
  paidThisMonth: string
  remainingThisMonth: string
  payments: PersonPaymentData[]
  deadline: string // fechamento usado como prazo
  deadlineCard: string | null
  weekly: WeeklyPlan | null
  totalOwed: string // tudo que ainda deve (empréstimos + a receber)
  loanCount: number
  receivableCount: number
}

export function key(name: string) {
  return name.trim().toLowerCase()
}

// Pessoa tirada da lista: o plano guarda "archived:<como pagava>". Nada do histórico é apagado.
export const ARCHIVED = 'archived:'
export function isArchived(frequency?: string | null) {
  return Boolean(frequency?.startsWith(ARCHIVED))
}
export function baseFrequency(frequency?: string | null) {
  return (frequency || 'monthly').replace(ARCHIVED, '')
}

function toKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

/** Todas as pessoas que te devem algo, com a cobrança do mês e o plano de pagamento. */
export async function peopleOverviewFor(userId: string, statementMonth: string): Promise<PersonOverview[]> {
  const monthDate = parseStatementMonth(statementMonth)

  const [charges, plans, payments, cards, allLoans, receivables] = await Promise.all([
    monthChargesFor(userId, statementMonth),
    prisma.personPaymentPlan.findMany({ where: { userId } }),
    prisma.personPayment.findMany({
      where: { userId, statementMonth: monthDate },
      orderBy: { paymentDate: 'asc' },
    }),
    prisma.card.findMany({ where: { userId }, select: { name: true, closingDay: true }, orderBy: { createdAt: 'asc' } }),
    prisma.cardLoan.findMany({ where: { userId } }),
    prisma.receivable.findMany({ where: { userId, status: { not: 'paid' } } }),
  ])

  // Parcelas de faturas que já passaram (sem "não pago") contam como pagas.
  const balances = await getLoanBalances(userId, allLoans)
  const loans = allLoans.filter(loan => balances.get(loan.id)?.status !== 'paid')

  const people = new Map<string, string>() // chave → nome como exibido
  const remember = (name: string) => {
    if (!people.has(key(name))) people.set(key(name), name.trim())
  }
  charges.forEach(charge => remember(charge.personName))
  loans.forEach(loan => remember(loan.borrowerName))
  receivables.forEach(receivable => remember(receivable.personName))
  plans.forEach(plan => remember(plan.personName))
  payments.forEach(payment => remember(payment.personName))

  const cardByName = new Map(cards.map(card => [card.name, card]))

  return Array.from(people.entries())
    .map(([personKey, personName]) => {
      const personCharges = charges.filter(charge => key(charge.personName) === personKey)
      const plan = plans.find(item => key(item.personName) === personKey)
      const personPayments = payments.filter(payment => key(payment.personName) === personKey)

      const monthTotal = personCharges.reduce((sum, charge) => sum.plus(charge.amount), new DecimalJS(0))
      const paid = personPayments.reduce((sum, payment) => sum.plus(payment.amount.toString()), new DecimalJS(0))

      // Prazo: o fechamento mais cedo entre os cartões que essa pessoa usou neste mês.
      const usedCards = personCharges
        .filter(charge => charge.sourceType === 'loan_installment')
        .map(charge => cardByName.get(charge.origin))
        .filter((card): card is { name: string; closingDay: number } => Boolean(card))
      const reference = usedCards.sort((a, b) => a.closingDay - b.closingDay)[0] || cards[0] || null
      const closingDay = reference?.closingDay ?? new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0).getDate()
      const closing = getClosingDate(monthDate, closingDay)
      const previousClosing = getClosingDate(addMonths(monthDate, -1), closingDay)

      const frequency = baseFrequency(plan?.frequency) === 'weekly' ? 'weekly' : 'monthly'
      const weekday = plan?.weekday ?? 3

      const personLoans = loans.filter(loan => key(loan.borrowerName) === personKey)
      const personReceivables = receivables.filter(item => key(item.personName) === personKey)
      const totalOwed = [
        ...personLoans.map(loan => balances.get(loan.id)!.remaining),
        ...personReceivables.map(item => new DecimalJS(item.amountTotal.toString()).minus(item.paidAmount.toString())),
      ].reduce((sum, value) => sum.plus(value), new DecimalJS(0))

      return {
        personName,
        frequency,
        weekday,
        charges: personCharges,
        monthTotal: monthTotal.toFixed(2),
        paidThisMonth: paid.toFixed(2),
        remainingThisMonth: DecimalJS.max(monthTotal.minus(paid), 0).toFixed(2),
        payments: personPayments.map(payment => ({
          id: payment.id,
          amount: payment.amount.toString(),
          paymentDate: toKey(payment.paymentDate),
          note: payment.note,
        })),
        deadline: toKey(closing),
        deadlineCard: reference?.name ?? null,
        weekly: frequency === 'weekly'
          ? buildWeeklyPlan({
              total: monthTotal,
              paid,
              previousClosing,
              closing,
              weekday,
              payments: personPayments.map(payment => ({ date: toKey(payment.paymentDate), amount: payment.amount.toString() })),
            })
          : null,
        totalOwed: totalOwed.toFixed(2),
        loanCount: personLoans.length,
        receivableCount: personReceivables.length,
        archived: isArchived(plan?.frequency),
      } satisfies PersonOverview & { archived: boolean }
    })
    // Quem foi tirado da lista só volta se passar a dever algo de novo
    .filter(person => !person.archived || Number(person.totalOwed) > 0 || Number(person.remainingThisMonth) > 0)
    .map(({ archived: _archived, ...person }) => person)
    .filter(person => Number(person.monthTotal) > 0 || Number(person.totalOwed) > 0 || person.payments.length > 0 || person.frequency === 'weekly')
    .sort((a, b) => Number(b.monthTotal) - Number(a.monthTotal) || a.personName.localeCompare(b.personName, 'pt-BR'))
}

