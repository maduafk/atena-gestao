'use server'

import { prisma } from '@/lib/db'
import { verifySession } from '@/lib/auth'
import { revalidatePath } from 'next/cache'
import { peopleOverviewFor, personDebtsFor, key, DebtItem } from '@/lib/people-data'
import { formatMonthDisplay, formatStatementMonth, getCurrentStatementMonthForCard, parseStatementMonth } from '@/lib/utils'
import { sanitizeDescription, validateEmail, validateUUID } from '@/lib/security'
import { WeeklyPlan } from '@/lib/weekly'

// Ligar uma pessoa das Cobranças à conta Cash.exe dela.
// Quem cobra coloca o e-mail da conta; a pessoa vê o convite e aceita ou recusa.
// Depois de aceito ela só VÊ o que deve a quem cobra (nada dos cartões, gastos ou outras pessoas).

export interface OwnerLink {
  personName: string
  email: string
  ownerName: string
  status: 'pending' | 'accepted' | 'declined'
}

export interface LinkInvite {
  id: string
  ownerName: string
}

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

async function sessionUser() {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { id: true, email: true } })
  if (!user) throw new Error('Não autorizado')
  return user
}

// ---------- quem cobra ----------

export async function getOwnerLinks(): Promise<{ links: OwnerLink[]; lastOwnerName: string }> {
  const user = await sessionUser()
  const links = await prisma.personLink.findMany({ where: { ownerUserId: user.id }, orderBy: { createdAt: 'desc' } })
  return {
    links: links.map(link => ({
      personName: link.personName,
      email: link.invitedEmail,
      ownerName: link.ownerName,
      status: link.status as OwnerLink['status'],
    })),
    lastOwnerName: links[0]?.ownerName ?? '',
  }
}

/** Manda o convite para a conta com esse e-mail. Ela vê na conta dela e aceita ou recusa. */
export async function invitePersonLink(input: { personName: string; email: string; ownerName: string }) {
  const user = await sessionUser()
  const personName = sanitizeDescription(input.personName).slice(0, 100)
  const ownerName = sanitizeDescription(input.ownerName).slice(0, 60)
  const email = String(input.email || '').trim().toLowerCase()
  if (personName.length < 2) throw new Error('Pessoa inválida')
  if (ownerName.length < 2) throw new Error('Diga como você quer aparecer para ela')
  const emailCheck = validateEmail(email)
  if (!emailCheck.valid) throw new Error(emailCheck.error || 'E-mail inválido')
  if (email === user.email.toLowerCase()) throw new Error('Esse é o seu próprio e-mail')

  const existing = (await prisma.personLink.findMany({ where: { ownerUserId: user.id } }))
    .find(link => key(link.personName) === key(personName))
  const data = { personName, ownerName, invitedEmail: email, linkedUserId: null, status: 'pending', respondedAt: null }
  if (existing) await prisma.personLink.update({ where: { id: existing.id }, data })
  else await prisma.personLink.create({ data: { ownerUserId: user.id, ...data } })
  revalidatePath('/people')
}

/** Desliga (ou cancela o convite). O que ela devia continua aqui normalmente. */
export async function removePersonLink(input: { personName: string }) {
  const user = await sessionUser()
  const links = await prisma.personLink.findMany({ where: { ownerUserId: user.id } })
  const ids = links.filter(link => key(link.personName) === key(input.personName)).map(link => link.id)
  if (ids.length > 0) await prisma.personLink.deleteMany({ where: { id: { in: ids }, ownerUserId: user.id } })
  revalidatePath('/people')
}

// ---------- quem deve ----------

export async function getMyLinkInvites(): Promise<LinkInvite[]> {
  const user = await sessionUser()
  const invites = await prisma.personLink.findMany({
    where: { invitedEmail: user.email.toLowerCase(), status: 'pending', NOT: { ownerUserId: user.id } },
    orderBy: { createdAt: 'asc' },
  })
  return invites.map(invite => ({ id: invite.id, ownerName: invite.ownerName }))
}

export async function respondLinkInvite(input: { id: string; accept: boolean }) {
  const user = await sessionUser()
  if (!validateUUID(input.id).valid) throw new Error('Convite inválido')
  const invite = await prisma.personLink.findFirst({
    where: { id: input.id, invitedEmail: user.email.toLowerCase(), status: 'pending' },
  })
  if (!invite) throw new Error('Esse convite não existe mais')
  await prisma.personLink.update({
    where: { id: invite.id },
    data: input.accept
      ? { status: 'accepted', linkedUserId: user.id, respondedAt: new Date() }
      : { status: 'declined', linkedUserId: null, respondedAt: new Date() },
  })
  revalidatePath('/')
}

/** A própria pessoa desliga a conta dela. */
export async function leavePersonLink(input: { id: string }) {
  const user = await sessionUser()
  if (!validateUUID(input.id).valid) throw new Error('Ligação inválida')
  await prisma.personLink.updateMany({
    where: { id: input.id, linkedUserId: user.id },
    data: { status: 'declined', linkedUserId: null, respondedAt: new Date() },
  })
  revalidatePath('/')
}

/** O que a pessoa logada deve para quem ligou a conta dela (só depois de aceitar). */
export async function getMyDebts(chosenMonth?: string): Promise<DebtView[]> {
  const user = await sessionUser()
  const validMonth = chosenMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(chosenMonth) ? chosenMonth : null
  const links = await prisma.personLink.findMany({
    where: { linkedUserId: user.id, status: 'accepted' },
    orderBy: { respondedAt: 'asc' },
  })
  const views: DebtView[] = []
  for (const link of links) {
    // Mesmo mês que quem cobra vê em Cobranças hoje.
    const card = await prisma.card.findFirst({ where: { userId: link.ownerUserId }, select: { closingDay: true }, orderBy: { createdAt: 'asc' } })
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
