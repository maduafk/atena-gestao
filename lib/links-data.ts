import { prisma } from '@/lib/db'
import { CREDIT_CARDS } from '@/lib/card-kind'
import { peopleOverviewFor, personDebtsFor, key, DebtItem } from '@/lib/people-data'
import { formatMonthDisplay, formatStatementMonth, getCurrentStatementMonthForCard, parseStatementMonth } from '@/lib/utils'
import { WeeklyPlan } from '@/lib/weekly'

// Não é server action: só chamar com o userId de quem já foi conferido.

export interface DebtView {
  linkId: string
  ownerName: string
  month: string
  isCurrentMonth: boolean // o mês em que quem cobra está agora (os pagamentos dele ainda não estão nas parcelas)
  monthLabel: string
  totalOwed: string
  monthTotal: string
  paidThisMonth: string
  remainingThisMonth: string
  frequency: 'monthly' | 'weekly'
  deadline: string
  weekly: WeeklyPlan | null
  charges: { description: string; amount: string; installmentLabel: string; carried: boolean; originLabel: string }[]
  payments: { amount: string; paymentDate: string }[]
  // Tudo, não só o mês: cada compra com as parcelas e quanto cai nos próximos meses.
  items: DebtItem[]
  upcoming: { month: string; amount: string }[]
  totalPaid: string
}

/** O que essa pessoa deve para quem ligou a conta dela (só ligações aceitas). */
export async function myDebtsFor(userId: string, chosenMonth?: string): Promise<DebtView[]> {
  const validMonth = chosenMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(chosenMonth) ? chosenMonth : null
  const links = await prisma.personLink.findMany({
    where: { linkedUserId: userId, status: 'accepted' },
    orderBy: { respondedAt: 'asc' },
  })
  const views: DebtView[] = []
  for (const link of links) {
    // Mesmo mês que quem cobra vê em Cobranças hoje.
    const card = await prisma.card.findFirst({ where: { userId: link.ownerUserId, ...CREDIT_CARDS }, select: { closingDay: true }, orderBy: { createdAt: 'asc' } })
    const currentMonth = formatStatementMonth(card ? getCurrentStatementMonthForCard(card.closingDay) : new Date())
    const month = validMonth ?? currentMonth
    const person = (await peopleOverviewFor(link.ownerUserId, month)).find(item => key(item.personName) === key(link.personName))
    const debts = await personDebtsFor(link.ownerUserId, link.personName, month)

    views.push({
      linkId: link.id,
      ownerName: link.ownerName,
      month,
      isCurrentMonth: month === currentMonth,
      monthLabel: formatMonthDisplay(parseStatementMonth(month)),
      totalOwed: person?.totalOwed ?? '0.00',
      monthTotal: person?.monthTotal ?? '0.00',
      paidThisMonth: person?.paidThisMonth ?? '0.00',
      remainingThisMonth: person?.remainingThisMonth ?? '0.00',
      frequency: person?.frequency ?? 'monthly',
      deadline: person?.deadline ?? '',
      weekly: person?.weekly ?? null,
      // Só o que é dela; o nome do cartão de quem cobra não vai junto.
      charges: (person?.charges ?? []).map(charge => ({
        description: charge.description,
        amount: charge.amount,
        installmentLabel: charge.installmentLabel,
        carried: charge.carried,
        originLabel: charge.originLabel,
      })),
      payments: (person?.payments ?? []).map(payment => ({ amount: payment.amount, paymentDate: payment.paymentDate })),
      items: debts.items,
      upcoming: debts.upcoming,
      totalPaid: debts.totalPaid,
    })
  }
  return views
}
