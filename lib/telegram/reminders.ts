import DecimalJS from 'decimal.js'
import { prisma } from '@/lib/db'
import { CREDIT_CARDS } from '@/lib/card-kind'
import { peopleOverviewFor } from '@/lib/people-data'
import { myDebtsFor } from '@/lib/links-data'
import { formatCurrency, formatStatementMonth, getCurrentStatementMonthForCard, getDueDate } from '@/lib/utils'
import { esc, Telegram, TelegramError } from './api'
import { brazilNow, daysBetween } from '@/lib/brazil-time'
import { upcomingFor } from '@/lib/plan-data'

// Lembretes de manhã (uma vez por dia, das 9h às 21h de Brasília):
// fatura vencendo, dia de cobrar quem te deve e, para quem deve, dia de pagar.

const NOTICE_DAYS = [0, 1, 3]

function money(value: DecimalJS.Value) {
  return formatCurrency(new DecimalJS(value).toNumber())
}

function pad(value: number) {
  return String(value).padStart(2, '0')
}

function shortDate(key: string) {
  const [, m, d] = key.split('-')
  return `${d}/${m}`
}

function addDays(key: string, days: number) {
  const [y, m, d] = key.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d + days))
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
}

function whenLabel(days: number) {
  return days === 0 ? 'hoje' : days === 1 ? 'amanhã' : `em ${days} dias`
}

/** As linhas do lembrete de hoje para essa conta (vazio = nada para avisar). */
export async function remindersFor(userId: string, today: string): Promise<string[]> {
  const lines: string[] = []
  const [ty, tm, td] = today.split('-').map(Number)
  const todayDate = new Date(ty, tm - 1, td)

  // Faturas vencendo
  const cards = await prisma.card.findMany({ where: { userId, ...CREDIT_CARDS }, orderBy: { createdAt: 'asc' } })
  for (const card of cards) {
    for (const offset of [-1, 0, 1]) {
      const month = new Date(ty, tm - 1 + offset, 1)
      const due = getDueDate(month, card.closingDay, card.dueDay)
      const days = Math.round((due.getTime() - todayDate.getTime()) / 86_400_000)
      if (!NOTICE_DAYS.includes(days)) continue
      const [total, paid] = await Promise.all([
        prisma.cardInstallment.aggregate({ where: { userId, cardId: card.id, statementMonth: month }, _sum: { amount: true } }),
        prisma.cardPayment.aggregate({ where: { userId, cardId: card.id, statementMonth: month }, _sum: { amount: true } }),
      ])
      const open = new DecimalJS(total._sum.amount?.toString() || 0).minus(paid._sum.amount?.toString() || 0)
      if (open.greaterThan(0.005)) {
        lines.push(`💳 Fatura do <b>${esc(card.name)}</b> vence ${whenLabel(days)} (${pad(due.getDate())}/${pad(due.getMonth() + 1)}): <b>${money(open)}</b>`)
      }
    }
  }

  // Contas da conta (fixas, assinaturas no débito, o que está marcado) que saem amanhã
  const bills = (await upcomingFor(userId, today, 1)).filter(item => item.kind === 'out' && daysBetween(today, item.date) === 1)
  if (bills.length > 0) {
    const total = bills.reduce((sum, item) => sum.minus(item.amount), new DecimalJS(0))
    lines.push(`🏦 Amanhã sai da conta: ${bills.map(item => `<b>${esc(item.label)}</b> ${money(new DecimalJS(item.amount).abs())}`).join(', ')}${bills.length > 1 ? ` (total ${money(total)})` : ''}`)
  }

  // Quem te deve
  const first = cards[0]
  const month = formatStatementMonth(first ? getCurrentStatementMonthForCard(first.closingDay) : todayDate)
  const people = await peopleOverviewFor(userId, month)
  for (const person of people) {
    if (Number(person.remainingThisMonth) <= 0) continue
    if (person.weekly) {
      const slot = person.weekly.slots.find(item => item.date === today && item.status !== 'paid')
      if (slot && Number(slot.suggested) > 0) {
        const behind = Number(person.weekly.behind) > 0 ? ` (tem ${money(person.weekly.behind)} atrasado)` : ''
        lines.push(`🗓️ Hoje é dia de cobrar <b>${esc(person.personName)}</b>: <b>${money(slot.suggested)}</b>${behind}`)
      }
    } else {
      const days = NOTICE_DAYS.find(day => addDays(today, day) === person.deadline)
      if (days !== undefined) lines.push(`📌 <b>${esc(person.personName)}</b> tem que te pagar <b>${money(person.remainingThisMonth)}</b> até ${days === 0 ? 'hoje' : shortDate(person.deadline)}`)
    }
  }

  // O que você deve (quem ligou sua conta em Cobranças)
  const debts = await myDebtsFor(userId)
  for (const view of debts) {
    if (Number(view.remainingThisMonth) <= 0) continue
    if (view.weekly) {
      const slot = view.weekly.slots.find(item => item.date === today && item.status !== 'paid')
      if (slot && Number(slot.suggested) > 0) lines.push(`🐱 Hoje é dia de acertar com <b>${esc(view.ownerName)}</b>: <b>${money(slot.suggested)}</b>. Sem pressão… mas o Agiogato tá olhando. 👀`)
    } else {
      const days = NOTICE_DAYS.find(day => addDays(today, day) === view.deadline)
      if (days !== undefined) lines.push(`🐱 Você tem que pagar <b>${money(view.remainingThisMonth)}</b> para <b>${esc(view.ownerName)}</b> até ${days === 0 ? 'hoje' : shortDate(view.deadline)}.`)
    }
  }

  return lines
}

/** Manda o lembrete do dia para cada conta que ainda não recebeu hoje. */
export async function runReminders(tg: Telegram, now = new Date()) {
  const { today, hour } = brazilNow(now)
  if (hour < 9 || hour >= 21) return

  const links = await prisma.telegramLink.findMany({
    where: { chatId: { not: null }, reminders: true, user: { isActive: true }, OR: [{ lastReminderOn: null }, { NOT: { lastReminderOn: today } }] },
    select: { id: true, userId: true, chatId: true },
  })
  for (const link of links) {
    // Marca antes de mandar: se o bot reiniciar no meio, ninguém recebe duas vezes.
    const claimed = await prisma.telegramLink.updateMany({
      where: { id: link.id, OR: [{ lastReminderOn: null }, { NOT: { lastReminderOn: today } }] },
      data: { lastReminderOn: today },
    })
    if (claimed.count === 0 || link.chatId === null) continue
    try {
      const lines = await remindersFor(link.userId, today)
      if (lines.length === 0) continue
      await tg.sendMessage(link.chatId.toString(), `☀️ <b>Bom dia! O Agiogato passou para lembrar:</b>\n\n${lines.join('\n\n')}`)
    } catch (error) {
      // Bloquearam o bot: desliga essa conversa.
      if (error instanceof TelegramError && error.status === 403) {
        await prisma.telegramLink.update({ where: { id: link.id }, data: { chatId: null } })
      } else {
        console.error('[bot] lembrete falhou:', error instanceof Error ? error.message : error)
      }
    }
  }
}
