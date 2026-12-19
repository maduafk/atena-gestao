import { Prisma } from '@prisma/client'
import { Decimal } from '@prisma/client/runtime/library'
import DecimalJS from 'decimal.js'
import { randomBytes } from 'crypto'
import { prisma } from '@/lib/db'
import { guessCategory } from '@/lib/categorize'
import { createPurchaseFor } from '@/lib/purchase-data'
import { getBalanceFor } from '@/lib/balance-data'
import { generateRecurringFor, syncAutoPaidStatementsFor, syncSubscriptionsFor } from '@/lib/sync-data'
import { peopleOverviewFor } from '@/lib/people-data'
import { myDebtsFor } from '@/lib/links-data'
import { sanitizeDescription } from '@/lib/security'
import { brazilNow, shortDay } from '@/lib/brazil-time'
import { CREDIT_CARDS } from '@/lib/card-kind'
import { categoryTotalsFor, limitsMapFor } from '@/lib/category-data'
import { deleteSavingsMoveFor, goalsFor, moveSavingsFor } from '@/lib/goals-data'
import { accountSummaryFor } from '@/lib/home-data'
import { dayPlanFor } from '@/lib/plan-data'
import {
  formatCurrency, formatMonthDisplay, formatStatementMonth, getClosingDate, getCurrentStatementMonthForCard,
  getDueDate, getStatementMonthForPurchase, parseLocalDate, parseStatementMonth, splitIntoInstallments,
} from '@/lib/utils'
import { esc, Keyboard, Telegram, TgCallbackQuery, TgMessage, TgUpdate } from './api'
import { EntryKind, parseEntry, parseMoney } from './parse'
import { hashLinkToken, isLinkTokenShape } from './link'

// O Agiogato: entende a frase, mostra o que entendeu e só salva depois do "Salvar".
// Cada conversa só mexe na conta ligada a ela (pelo chat do Telegram).

export const BOT_COMMANDS = [
  { command: 'hoje', description: 'Quanto dá para gastar hoje' },
  { command: 'gasto', description: 'Anotar um gasto' },
  { command: 'entrada', description: 'Anotar dinheiro que entrou' },
  { command: 'extrato', description: 'O que entrou e saiu da conta no mês' },
  { command: 'cofrinhos', description: 'Quanto você já guardou' },
  { command: 'saldo', description: 'Quanto sobra este mês' },
  { command: 'fatura', description: 'Faturas dos cartões' },
  { command: 'deve', description: 'Quem te deve' },
  { command: 'devo', description: 'O que você deve (se alguém ligou sua conta)' },
  { command: 'lembretes', description: 'Ligar ou desligar os avisos' },
  { command: 'ajuda', description: 'Exemplos do que mandar' },
  { command: 'desligar', description: 'Desligar este Telegram da conta' },
]

const APP_URL = (process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || '').replace(/\/$/, '')
const PENDING_MINUTES = 30
const UNDO_HOURS = 24

type Awaiting = 'amount' | 'description' | 'kind' | 'card' | 'installments' | 'confirm' | 'goal'

interface Pending {
  nonce: string
  at: number
  kind: EntryKind | null
  amount: string | null
  installments: number | null
  wantsInstallments: boolean
  cardId: string | null
  date: string
  description: string
  awaiting: Awaiting
}

interface CardInfo {
  id: string
  name: string
  closingDay: number
  kind: string // credit, debit ou both
}

interface Ctx {
  tg: Telegram
  chatId: number
  linkId: string
  userId: string
}

function pad(value: number) {
  return String(value).padStart(2, '0')
}

function dayMonth(date: Date) {
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`
}

function keyLabel(key: string) {
  const [y, m, d] = key.split('-')
  return `${d}/${m}/${y}`
}

function money(value: DecimalJS.Value) {
  return formatCurrency(new DecimalJS(value).toNumber())
}

// ---------- limite de mensagens por conversa ----------

const recent = new Map<number, number[]>()
function tooMany(chatId: number) {
  const now = Date.now()
  const list = (recent.get(chatId) || []).filter(time => now - time < 60_000)
  list.push(now)
  recent.set(chatId, list)
  if (recent.size > 5000) recent.clear()
  return list.length > 40
}

/** Só para os testes. */
export function resetRateLimits() {
  recent.clear()
}

// ---------- textos ----------

const EXAMPLES = [
  '🏦 <b>Saiu da conta</b>',
  '• <i>gastei 45,90 no mercado no débito</i>',
  '• <i>paguei a luz 120 no pix ontem</i>',
  '💰 <b>Entrou dinheiro</b>',
  '• <i>entrou 1500 na conta</i>',
  '• <i>recebi 3 mil de salário dia 5</i>',
  '💳 <b>Cartão de crédito</b>',
  '• <i>comprei um tênis de 300 em 3x no nubank</i>',
  '🐷 <b>Cofrinho</b>',
  '• <i>guardei 50 na viagem</i>',
].join('\n')

const HELP = [
  'Me manda do seu jeito, que eu anoto:',
  EXAMPLES,
  '',
  'Sempre mostro o que entendi antes de salvar. Se faltar algo (cartão, parcelas), eu pergunto.',
  '',
  '/hoje · quanto dá para gastar hoje',
  '/extrato · o que entrou e saiu da conta',
  '/cofrinhos · quanto você já guardou',
  '/saldo · quanto sobra este mês',
  '/fatura · faturas dos cartões',
  '/deve · quem te deve',
  '/devo · o que você deve (se alguém ligou sua conta)',
  '/lembretes · ligar ou desligar os avisos',
  '/desligar · desligar este Telegram',
].join('\n')

function notLinkedText() {
  return [
    'Miau! 🐱💰 Eu sou o <b>Agiogato</b>, o cobrador oficial do Cash.exe.',
    '',
    `Para eu anotar seus gastos, ligue sua conta: entre no Cash.exe${APP_URL ? ` (${esc(APP_URL)})` : ''} → <b>Configurações</b> → <b>Ligar ao Telegram</b>.`,
  ].join('\n')
}

// ---------- conta ligada ----------

async function linkForChat(chatId: number) {
  return prisma.telegramLink.findUnique({
    where: { chatId: BigInt(chatId) },
    include: { user: { select: { id: true, isActive: true } } },
  })
}

async function userCards(userId: string): Promise<CardInfo[]> {
  return prisma.card.findMany({ where: { userId }, select: { id: true, name: true, closingDay: true, kind: true }, orderBy: { createdAt: 'asc' } })
}

/** Cartões com fatura: os únicos em que dá para comprar no crédito. */
function creditOnly(cards: CardInfo[]) {
  return cards.filter(card => card.kind !== 'debit')
}

function plain(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

const UUID = /^[0-9a-f-]{36}$/i

async function recommendedMonth(userId: string) {
  const card = await prisma.card.findFirst({ where: { userId, ...CREDIT_CARDS }, select: { closingDay: true }, orderBy: { createdAt: 'asc' } })
  return formatStatementMonth(card ? getCurrentStatementMonthForCard(card.closingDay) : new Date())
}

async function savePending(linkId: string, pending: Pending | null) {
  await prisma.telegramLink.update({
    where: { id: linkId },
    data: { pending: pending ? (pending as unknown as Prisma.InputJsonValue) : Prisma.DbNull },
  })
}

function readPending(value: Prisma.JsonValue | null): Pending | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const pending = value as unknown as Pending
  if (!pending.nonce || Date.now() - pending.at > PENDING_MINUTES * 60_000) return null
  return pending
}

// ---------- entrada principal ----------

export async function handleUpdate(tg: Telegram, update: TgUpdate) {
  if (update.message) return handleMessage(tg, update.message)
  if (update.callback_query) return handleCallback(tg, update.callback_query)
}

async function handleMessage(tg: Telegram, message: TgMessage) {
  if (message.chat.type !== 'private' || !message.from || message.from.id !== message.chat.id) return
  const chatId = message.chat.id
  if (tooMany(chatId)) return

  const text = (message.text || '').trim()
  const command = text.startsWith('/') ? text.slice(1).split(/\s+/)[0].split('@')[0].toLowerCase() : null
  const arg = command ? text.split(/\s+/).slice(1).join(' ').trim() : ''

  if (command === 'start' && arg) return linkAccount(tg, chatId, arg, message.from.first_name)

  const link = await linkForChat(chatId)
  if (!link) return tg.sendMessage(chatId, notLinkedText())
  if (!link.user.isActive) return tg.sendMessage(chatId, 'Sua conta do Cash.exe está desativada. Fale com quem te deu o acesso.')
  const ctx: Ctx = { tg, chatId, linkId: link.id, userId: link.userId }

  if (!text) return tg.sendMessage(chatId, 'Por enquanto eu só entendo mensagem escrita. 🐱')

  if (command) {
    switch (command) {
      case 'start':
      case 'ajuda':
      case 'help':
        return tg.sendMessage(chatId, `Miau! 🐱💰 Sua conta está ligada.\n\n${HELP}`)
      case 'hoje': return sendToday(ctx)
      case 'gasto': return startEntry(ctx, `gastei ${arg}`)
      case 'entrada': return startEntry(ctx, `entrou ${arg}`)
      case 'extrato': return sendStatement(ctx)
      case 'cofrinho':
      case 'cofrinhos': return sendGoals(ctx)
      case 'saldo': return sendBalance(ctx)
      case 'fatura':
      case 'faturas': return sendBills(ctx)
      case 'deve': return sendWhoOwes(ctx)
      case 'devo': return sendWhatIOwe(ctx)
      case 'lembretes': return toggleReminders(ctx, !link.reminders)
      case 'desligar': return unlink(ctx)
      case 'cancelar':
        await savePending(link.id, null)
        return tg.sendMessage(chatId, 'Cancelado. Nada foi anotado.')
      default:
        return tg.sendMessage(chatId, `Esse comando eu não conheço. 😿\n\n${HELP}`)
    }
  }

  const pending = readPending(link.pending)
  const normalized = text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  if (pending && ['cancelar', 'cancela', 'nao', 'deixa', 'esquece'].includes(normalized)) {
    await savePending(link.id, null)
    return tg.sendMessage(chatId, 'Cancelado. Nada foi anotado.')
  }

  if (pending?.awaiting === 'amount') {
    const amount = parseMoney(text.replace(/\s+/g, '').toLowerCase()) ?? Number(parseEntry(text, { today: pending.date, cards: [] }).amount || 0)
    if (!amount || amount <= 0) return tg.sendMessage(chatId, 'Não entendi o valor. Manda só o número, tipo <b>45,90</b>. (ou "cancelar")')
    // "45 mercado" responde as duas coisas de uma vez.
    const extra = pending.description ? '' : sanitizeDescription(parseEntry(sanitizeDescription(text), { today: pending.date, cards: [] }).description).slice(0, 120)
    return advance(ctx, { ...pending, amount: amount.toFixed(2), description: pending.description || extra })
  }
  if (pending?.awaiting === 'description') {
    const description = sanitizeDescription(text).slice(0, 120)
    if (description.length < 2) return tg.sendMessage(chatId, 'Me diz em poucas palavras o que foi (ex: <i>mercado</i>, <i>uber</i>).')
    return advance(ctx, { ...pending, description: description.charAt(0).toUpperCase() + description.slice(1) })
  }
  if (pending?.awaiting === 'installments' && /^\d{1,2}\s*x?$/i.test(text)) {
    const count = parseInt(text, 10)
    if (count < 1 || count > 48) return tg.sendMessage(chatId, 'Dá para parcelar de 1 a 48 vezes.')
    return advance(ctx, { ...pending, installments: count, wantsInstallments: false })
  }

  return startEntry(ctx, text)
}

async function startEntry(ctx: Ctx, text: string) {
  if (/^(guardei|guardar|guarda|poupei|juntei)\b/.test(plain(text))) return startSaving(ctx, text)

  const { today } = brazilNow()
  const cards = await userCards(ctx.userId)
  const parsed = parseEntry(sanitizeDescription(text), { today, cards })

  if (parsed.intent === 'bill_payment') {
    return ctx.tg.sendMessage(ctx.chatId, 'Pagamento de fatura eu ainda não anoto por aqui. 😿 A fatura vencida já vira paga sozinha, ou você marca no site, em Cartões.')
  }
  if (parsed.intent === 'unknown') {
    return ctx.tg.sendMessage(ctx.chatId, `Não entendi. 😿 Tenta assim:\n${EXAMPLES}\n\nOu /ajuda.`)
  }

  // Cartão só de débito não tem fatura; e quem não tem cartão de crédito, quando gasta, gasta da conta.
  const named = cards.find(card => card.id === parsed.cardId)
  let kind = parsed.kind
  if (kind === 'card' && named?.kind === 'debit') kind = 'debit'
  if (!kind && creditOnly(cards).length === 0 && /\b(comprei|compra|gastei|gasto|paguei|pago|torrei)\b/.test(plain(text))) kind = 'debit'

  const pending: Pending = {
    nonce: randomBytes(4).toString('hex'),
    at: Date.now(),
    kind,
    amount: parsed.amount,
    installments: parsed.installments,
    wantsInstallments: parsed.wantsInstallments,
    cardId: parsed.cardId,
    date: parsed.date,
    description: sanitizeDescription(parsed.description).slice(0, 120),
    awaiting: 'confirm',
  }
  return advance(ctx, pending)
}

/** Vê o que ainda falta saber, pergunta (ou mostra o resumo para salvar). */
async function advance(ctx: Ctx, input: Pending, editMessageId?: number) {
  const pending: Pending = { ...input, at: Date.now() }
  const allCards = await userCards(ctx.userId)
  const cards = creditOnly(allCards)
  const n = pending.nonce
  const cancel = { text: '❌ Cancelar', callback_data: `x:${n}` }
  let text: string
  let keyboard: Keyboard

  if (pending.kind === 'card' && pending.cardId && !cards.some(card => card.id === pending.cardId)) pending.cardId = null
  if (pending.kind === 'card' && !pending.cardId && cards.length === 1) pending.cardId = cards[0].id
  const head = pending.amount ? `<b>${money(pending.amount)}</b>${pending.description ? ` · ${esc(pending.description)}` : ''}` : ''

  if (!pending.amount) {
    pending.awaiting = 'amount'
    text = `Quanto foi${pending.description ? ` <b>${esc(pending.description)}</b>` : ''}? Manda só o número, tipo <b>45,90</b>.`
    keyboard = [[cancel]]
  } else if (!pending.kind || (pending.kind === 'card' && cards.length === 0)) {
    pending.awaiting = 'kind'
    pending.kind = null
    const noCards = cards.length === 0 && input.kind === 'card'
    text = noCards
      ? `${head}\nVocê ainda não tem cartão no Cash.exe. Cadastre em <b>Cartões</b> no site, ou lance como saída da conta:`
      : `${head}\nFoi em qual?`
    keyboard = [
      [{ text: '🏦 Débito / Pix', callback_data: `k:${n}:debit` }, ...(noCards ? [] : [{ text: '💰 Entrou dinheiro', callback_data: `k:${n}:income` }])],
      ...cards.map(card => [{ text: `💳 ${card.name}`, callback_data: `c:${n}:${card.id}` }]),
      [cancel],
    ]
  } else if (pending.kind === 'card' && !pending.cardId) {
    pending.awaiting = 'card'
    text = `${head}\nEm qual cartão?`
    keyboard = [...cards.map(card => [{ text: `💳 ${card.name}`, callback_data: `c:${n}:${card.id}` }]), [cancel]]
  } else if (pending.kind === 'card' && pending.installments === null && pending.wantsInstallments) {
    pending.awaiting = 'installments'
    text = `${head}\nEm quantas vezes? (toque ou digite o número)`
    keyboard = [
      [1, 2, 3, 4, 5, 6].map(count => ({ text: count === 1 ? 'À vista' : `${count}x`, callback_data: `n:${n}:${count}` })),
      [8, 10, 12, 18, 24].map(count => ({ text: `${count}x`, callback_data: `n:${n}:${count}` })),
      [cancel],
    ]
  } else if (!pending.description && pending.kind !== 'income') {
    pending.awaiting = 'description'
    text = `${head}\nO que foi? Me diz em poucas palavras (ex: <i>mercado</i>, <i>tênis</i>, <i>uber</i>).`
    keyboard = [[cancel]]
  } else {
    if (pending.kind === 'card' && pending.installments === null) pending.installments = 1
    pending.awaiting = 'confirm'
    text = `${summary(pending, allCards)}\n\nSalvo?`
    keyboard = [
      [{ text: '✅ Salvar', callback_data: `s:${n}` }, ...(pending.kind === 'card' ? [{ text: '🔢 Parcelas', callback_data: `p:${n}` }] : [])],
      [cancel],
    ]
  }

  await savePending(ctx.linkId, pending)
  if (editMessageId) await ctx.tg.editMessage(ctx.chatId, editMessageId, text, keyboard)
  else await ctx.tg.sendMessage(ctx.chatId, text, keyboard)
}

function entryCategory(pending: Pending) {
  return guessCategory(pending.description, pending.kind === 'income' ? 'income' : 'spending')
}

/** O cartão citado na frase, se ele passa no débito. */
function debitCard(pending: Pending, cards: CardInfo[]) {
  return pending.kind === 'debit' ? cards.find(card => card.id === pending.cardId && card.kind !== 'credit') : undefined
}

function summary(pending: Pending, cards: CardInfo[]) {
  const amount = new DecimalJS(pending.amount || 0)
  const description = esc(pending.description || 'Entrada')
  const category = entryCategory(pending)
  const lines: string[] = []

  if (pending.kind === 'card') {
    const card = cards.find(item => item.id === pending.cardId)!
    const count = pending.installments || 1
    const parts = splitIntoInstallments(amount, count)
    const split = count === 1
      ? 'à vista'
      : parts.every(part => part.equals(parts[0]))
        ? `em ${count}x de ${money(parts[0])}`
        : `em ${count}x (1ª de ${money(parts[0])}, depois ${money(parts[1])})`
    const statement = getStatementMonthForPurchase(parseLocalDate(pending.date), card.closingDay)
    lines.push(`💳 <b>Compra no ${esc(card.name)}</b>`)
    lines.push(`${description} · <b>${money(amount)}</b> ${split}`)
    lines.push(`📅 ${keyLabel(pending.date)} · cai na fatura de ${formatMonthDisplay(statement)}`)
  } else if (pending.kind === 'debit') {
    const card = debitCard(pending, cards)
    lines.push(card ? `💳 <b>Débito no ${esc(card.name)}</b>` : '🏦 <b>Saída da conta</b> (débito, pix, boleto)')
    lines.push(`${description} · <b>${money(amount)}</b>`)
    lines.push(`📅 ${keyLabel(pending.date)}`)
  } else {
    lines.push('💰 <b>Entrada na conta</b>')
    lines.push(`${description} · <b>${money(amount)}</b>`)
    lines.push(`📅 ${keyLabel(pending.date)}`)
  }
  lines.push(`🏷️ ${esc(category)}`)
  return lines.join('\n')
}

// ---------- botões ----------

async function handleCallback(tg: Telegram, query: TgCallbackQuery) {
  const message = query.message
  if (!message || message.chat.type !== 'private' || query.from.id !== message.chat.id) {
    await tg.answerCallback(query.id)
    return
  }
  const chatId = message.chat.id
  if (tooMany(chatId)) return tg.answerCallback(query.id)

  const link = await linkForChat(chatId)
  if (!link || !link.user.isActive) {
    await tg.answerCallback(query.id, 'Esta conversa não está ligada a uma conta.')
    return
  }
  const ctx: Ctx = { tg, chatId, linkId: link.id, userId: link.userId }
  const [op, a, b] = String(query.data || '').split(':')

  if (op === 'u') {
    await tg.answerCallback(query.id)
    return undo(ctx, message.message_id, a, b)
  }

  const pending = readPending(link.pending)
  if (!pending || pending.nonce !== a) {
    // Não mexe na mensagem: pode ser o "Anotado!" com o botão de desfazer.
    await tg.answerCallback(query.id, 'Esse botão já foi usado ou é de uma mensagem antiga.')
    return
  }
  await tg.answerCallback(query.id)

  switch (op) {
    case 'x':
      await savePending(link.id, null)
      return tg.editMessage(chatId, message.message_id, 'Cancelado. Nada foi anotado.')
    case 'c': {
      const cards = creditOnly(await userCards(link.userId))
      if (!cards.some(card => card.id === b)) return advance(ctx, pending, message.message_id)
      return advance(ctx, { ...pending, kind: 'card', cardId: b }, message.message_id)
    }
    case 'k':
      if (b !== 'debit' && b !== 'income') return
      return advance(ctx, { ...pending, kind: b, cardId: null, installments: null, wantsInstallments: false }, message.message_id)
    case 'n': {
      const count = Number(b)
      if (!Number.isInteger(count) || count < 1 || count > 48) return
      return advance(ctx, { ...pending, installments: count, wantsInstallments: false }, message.message_id)
    }
    case 'p':
      return advance(ctx, { ...pending, installments: null, wantsInstallments: true }, message.message_id)
    case 'g':
      return saveInGoal(ctx, pending, b, message.message_id)
    case 's':
      return saveEntry(ctx, link.id, pending, message.message_id)
  }
}

/** Tira o pendente antes de salvar: dois toques no botão não lançam duas vezes. */
async function claimPending(linkId: string, pending: Pending) {
  const claimed = await prisma.telegramLink.updateMany({
    where: { id: linkId, pending: { path: ['nonce'], equals: pending.nonce } },
    data: { pending: Prisma.DbNull },
  })
  return claimed.count > 0
}

async function saveEntry(ctx: Ctx, linkId: string, pending: Pending, messageId: number) {
  if (pending.awaiting !== 'confirm' || !pending.amount || !pending.kind) return advance(ctx, pending, messageId)

  if (!(await claimPending(linkId, pending))) return

  const cards = await userCards(ctx.userId)
  const description = pending.description || 'Entrada'
  const category = entryCategory(pending)
  const text = summary(pending, cards)

  try {
    let undoData: string
    if (pending.kind === 'card') {
      const purchase = await createPurchaseFor(ctx.userId, {
        cardId: pending.cardId!,
        description,
        amountTotal: pending.amount,
        purchaseDate: pending.date,
        installments: pending.installments || 1,
        category,
      })
      undoData = `u:p:${purchase.id}`
    } else if (pending.kind === 'debit') {
      const row = await prisma.debitTransaction.create({
        data: { userId: ctx.userId, description, category, amount: new Decimal(pending.amount), date: parseLocalDate(pending.date), cardId: debitCard(pending, cards)?.id || null },
      })
      undoData = `u:d:${row.id}`
    } else {
      const row = await prisma.incomeTransaction.create({
        data: { userId: ctx.userId, description, category, amount: new Decimal(pending.amount), date: parseLocalDate(pending.date) },
      })
      undoData = `u:i:${row.id}`
    }
    const signoff = pending.kind === 'income' ? 'Dinheiro na conta, o Agiogato aprova. 🐱👍' : 'O Agiogato não esquece. 🐱💰'
    const extra = pending.kind === 'income' ? '' : await afterSpending(ctx, category, pending.kind === 'debit')
    await ctx.tg.editMessage(ctx.chatId, messageId, `✅ <b>Anotado!</b>\n${text}${extra}\n\n${signoff}`, [[{ text: '↩️ Desfazer', callback_data: undoData }]])
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'erro inesperado'
    await ctx.tg.editMessage(ctx.chatId, messageId, `😿 Não deu para salvar: ${esc(reason)}\n\n${text}\n\nNada foi anotado.`)
  }
}

async function undo(ctx: Ctx, messageId: number, type: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id || '')) return
  const since = new Date(Date.now() - UNDO_HOURS * 3_600_000)
  let removed = 0
  if (type === 'p') removed = (await prisma.cardPurchase.deleteMany({ where: { id, userId: ctx.userId, createdAt: { gte: since } } })).count
  else if (type === 'd') removed = (await prisma.debitTransaction.deleteMany({ where: { id, userId: ctx.userId, createdAt: { gte: since } } })).count
  else if (type === 'i') removed = (await prisma.incomeTransaction.deleteMany({ where: { id, userId: ctx.userId, createdAt: { gte: since } } })).count
  else if (type === 'g') removed = (await deleteSavingsMoveFor(ctx.userId, id, since).catch(() => false)) ? 1 : 0
  else return
  await ctx.tg.editMessage(
    ctx.chatId,
    messageId,
    removed > 0 ? '↩️ Desfeito. Apaguei esse lançamento.' : 'Esse lançamento já foi apagado ou é antigo demais para desfazer por aqui (apague no site).',
  )
}

// ---------- ligar e desligar ----------

async function linkAccount(tg: Telegram, chatId: number, token: string, firstName?: string) {
  if (!isLinkTokenShape(token)) return tg.sendMessage(chatId, notLinkedText())
  const link = await prisma.telegramLink.findUnique({
    where: { linkTokenHash: hashLinkToken(token) },
    include: { user: { select: { isActive: true } } },
  })
  if (!link || !link.linkTokenExpiresAt || link.linkTokenExpiresAt < new Date() || !link.user.isActive) {
    return tg.sendMessage(chatId, 'Esse link expirou ou já foi usado. 😿 Gere outro no Cash.exe, em <b>Configurações</b> → <b>Ligar ao Telegram</b>.')
  }
  const chat = BigInt(chatId)
  await prisma.$transaction([
    // Um Telegram fica ligado a uma conta só.
    prisma.telegramLink.updateMany({ where: { chatId: chat, NOT: { id: link.id } }, data: { chatId: null, pending: Prisma.DbNull } }),
    prisma.telegramLink.update({
      where: { id: link.id },
      data: {
        chatId: chat,
        telegramName: (firstName || '').slice(0, 60) || null,
        linkedAt: new Date(),
        linkTokenHash: null,
        linkTokenExpiresAt: null,
        pending: Prisma.DbNull,
      },
    }),
  ])
  return tg.sendMessage(chatId, `Miau! 🐱💰 Pronto, sua conta do Cash.exe está ligada. Eu sou o <b>Agiogato</b>.\n\n${HELP}`)
}

async function unlink(ctx: Ctx) {
  await prisma.telegramLink.update({ where: { id: ctx.linkId }, data: { chatId: null, pending: Prisma.DbNull, linkedAt: null } })
  return ctx.tg.sendMessage(ctx.chatId, 'Desliguei este Telegram da sua conta. Para ligar de novo: Cash.exe → Configurações → Ligar ao Telegram. Tchau! 🐱')
}

async function toggleReminders(ctx: Ctx, on: boolean) {
  await prisma.telegramLink.update({ where: { id: ctx.linkId }, data: { reminders: on } })
  return ctx.tg.sendMessage(ctx.chatId, on
    ? '🔔 Lembretes ligados. De manhã eu aviso de fatura vencendo e de dia de cobrar (ou de pagar).'
    : '🔕 Lembretes desligados. Para ligar de novo: /lembretes')
}

// ---------- consultas ----------

// ---------- dia a dia ----------

/** Deixa as contas fixas, assinaturas e faturas do mês em dia antes de somar. */
async function planFor(userId: string) {
  const { today } = brazilNow()
  await generateRecurringFor(userId, today.slice(0, 7))
  await syncSubscriptionsFor(userId)
  await syncAutoPaidStatementsFor(userId)
  return dayPlanFor(userId, today)
}

async function sendToday(ctx: Ctx) {
  const plan = await planFor(ctx.userId)
  if (!plan.started) {
    return ctx.tg.sendMessage(ctx.chatId, 'Ainda não sei quanto você tem na conta. 🐱 No site, no <b>Início</b>, toque em <b>Dizer meu saldo</b>. Ou manda o que entrou: <i>entrou 1500 na conta</i>.')
  }
  const left = new DecimalJS(plan.left)
  const lines = ['🐱 <b>Dá para gastar hoje</b>', '']
  if (Number(plan.short) > 0) {
    lines.push(`Nada. 🙀 Faltam <b>${money(plan.short)}</b> para ${Number(plan.openBills) > 0 ? 'a fatura e as contas' : 'as contas'} dos próximos dias.`)
    if (!plan.upcoming.some(item => item.kind === 'in')) lines.push('<i>Tem salário para cair? Cadastre em Conta → Entradas fixas, no site, e a conta muda.</i>')
  } else {
    lines.push(left.isNegative() ? `Já passou <b>${money(left.abs())}</b> do valor de hoje.` : `<b>${money(left)}</b>`)
    const until = plan.nextIncome
      ? `até entrar ${esc(plan.nextIncome.label)} (${shortDay(plan.nextIncome.date)})`
      : plan.byBudget ? 'para caber no seu teto do mês' : `para durar até ${shortDay(plan.until)}`
    lines.push(`<i>${money(plan.perDay)} por dia, ${until}</i>`)
  }
  if (Number(plan.spentToday) > 0) lines.push(`Hoje já saiu ${money(plan.spentToday)}.`)
  lines.push('', `Na conta agora: ${money(plan.cash)}`)
  if (Number(plan.openBills) > 0) lines.push(`Separado para a fatura: ${money(plan.openBills)}`)
  if (Number(plan.saved) > 0) lines.push(`Nos cofrinhos: ${money(plan.saved)}`)
  const next = plan.upcoming.slice(0, 4)
  if (next.length > 0) {
    lines.push('', '<b>Vem por aí</b>')
    for (const item of next) lines.push(`• ${shortDay(item.date)} ${esc(item.label)}: ${item.kind === 'in' ? '+' : '−'}${money(new DecimalJS(item.amount).abs())}`)
  }
  return ctx.tg.sendMessage(ctx.chatId, lines.join('\n'))
}

async function sendStatement(ctx: Ctx) {
  const { today } = brazilNow()
  const month = today.slice(0, 7)
  await planFor(ctx.userId)
  const account = await accountSummaryFor(ctx.userId, month, today, 12)
  const lines = [`🏦 <b>Sua conta · ${formatMonthDisplay(parseStatementMonth(month))}</b>`, '', `Entrou ${money(account.income)} · saiu ${money(account.debit)}`]
  if (account.entries.length === 0) lines.push('', 'Nada lançado ainda. Manda algo tipo <i>gastei 20 no mercado no débito</i>.')
  else {
    lines.push('')
    for (const entry of account.entries) lines.push(`${shortDay(entry.date)} ${entry.kind === 'income' ? '💰 +' : '🔸 −'}${money(entry.amount)} · ${esc(entry.description)}`)
  }
  return ctx.tg.sendMessage(ctx.chatId, lines.join('\n'))
}

// ---------- cofrinhos ----------

async function sendGoals(ctx: Ctx) {
  const goals = await goalsFor(ctx.userId, brazilNow().today)
  if (goals.length === 0) return ctx.tg.sendMessage(ctx.chatId, NO_GOALS)
  const lines = ['🐷 <b>Seus cofrinhos</b>', '']
  for (const goal of goals) {
    lines.push(`${goal.emoji} <b>${esc(goal.name)}</b>: ${money(goal.saved)}${goal.target ? ` de ${money(goal.target)} (${goal.percent}%)` : ''}`)
    if (goal.percent === 100) lines.push('   🎉 Meta batida!')
    else if (goal.perMonth) lines.push(`   <i>guarde ${money(goal.perMonth)} por mês para chegar na data</i>`)
  }
  lines.push('', 'Para guardar, manda: <i>guardei 50 na viagem</i>')
  return ctx.tg.sendMessage(ctx.chatId, lines.join('\n'))
}

const NO_GOALS = 'Você ainda não tem cofrinho. 🐷 Crie um no site, em <b>Conta</b> → <b>Cofrinhos</b>, e depois é só mandar <i>guardei 50 na viagem</i>.'

/** "guardei 50 na viagem": mostra o cofrinho e só guarda depois do toque. */
async function startSaving(ctx: Ctx, text: string) {
  const { today } = brazilNow()
  const goals = await goalsFor(ctx.userId, today)
  if (goals.length === 0) return ctx.tg.sendMessage(ctx.chatId, NO_GOALS)
  const amount = parseEntry(text, { today, cards: [] }).amount
  if (!amount) return ctx.tg.sendMessage(ctx.chatId, 'Quanto você guardou? Manda tudo junto: <i>guardei 50 na viagem</i>.')

  const words = plain(text).split(/[^a-z0-9]+/).filter(word => word.length > 2)
  const named = goals.filter(goal => plain(goal.name).split(/[^a-z0-9]+/).some(word => word.length > 2 && words.includes(word)))
  const options = named.length > 0 ? named : goals
  const pending: Pending = {
    nonce: randomBytes(4).toString('hex'), at: Date.now(), kind: null, amount, installments: null, wantsInstallments: false,
    cardId: null, date: today, description: '', awaiting: 'goal',
  }
  await savePending(ctx.linkId, pending)
  const keyboard: Keyboard = [
    ...options.slice(0, 8).map(goal => [{ text: `${goal.emoji} ${options.length === 1 ? `Guardar em ${goal.name}` : goal.name}`, callback_data: `g:${pending.nonce}:${goal.id}` }]),
    [{ text: '❌ Cancelar', callback_data: `x:${pending.nonce}` }],
  ]
  return ctx.tg.sendMessage(ctx.chatId, `🐷 Guardar <b>${money(amount)}</b>${options.length === 1 ? ` em ${options[0].emoji} <b>${esc(options[0].name)}</b>?` : '. Em qual cofrinho?'}`, keyboard)
}

async function saveInGoal(ctx: Ctx, pending: Pending, goalId: string, messageId: number) {
  if (pending.awaiting !== 'goal' || !pending.amount || !UUID.test(goalId || '')) return
  if (!(await claimPending(ctx.linkId, pending))) return
  try {
    const move = await moveSavingsFor(ctx.userId, goalId, new DecimalJS(pending.amount), pending.date)
    const goal = (await goalsFor(ctx.userId, pending.date)).find(item => item.id === goalId)!
    const progress = goal.percent === 100 ? '\n🎉 Meta batida! O gato tá orgulhoso.' : goal.target ? `\nJá tem ${money(goal.saved)} de ${money(goal.target)} (${goal.percent}%).` : `\nJá tem ${money(goal.saved)}.`
    await ctx.tg.editMessage(ctx.chatId, messageId, `✅ <b>Guardado!</b>\n${goal.emoji} ${esc(goal.name)} · <b>${money(pending.amount)}</b>${progress}`, [[{ text: '↩️ Desfazer', callback_data: `u:g:${move.id}` }]])
  } catch (error) {
    await ctx.tg.editMessage(ctx.chatId, messageId, `😿 Não deu para guardar: ${esc(error instanceof Error ? error.message : 'erro inesperado')}`)
  }
}

/** Depois de anotar um gasto: quanto sobra para hoje e se a categoria está perto do limite. Nunca atrapalha o "Anotado". */
async function afterSpending(ctx: Ctx, category: string, showDay: boolean) {
  try {
    const { today } = brazilNow()
    const lines: string[] = []
    const limit = (await limitsMapFor(ctx.userId))[category]
    if (limit) {
      const spent = new DecimalJS((await categoryTotalsFor(ctx.userId, today.slice(0, 7))).find(item => item.category === category)?.amount || 0)
      if (spent.greaterThan(limit)) lines.push(`🙀 ${esc(category)}: passou ${money(spent.minus(limit))} do limite do mês.`)
      else if (spent.greaterThanOrEqualTo(new DecimalJS(limit).times(0.8))) lines.push(`👀 ${esc(category)}: só restam ${money(new DecimalJS(limit).minus(spent))} do limite do mês.`)
    }
    if (showDay) {
      const plan = await planFor(ctx.userId)
      if (Number(plan.perDay) > 0) lines.push(Number(plan.left) >= 0 ? `Hoje ainda dá para gastar <b>${money(plan.left)}</b>.` : `Passou ${money(new DecimalJS(plan.left).abs())} do valor de hoje.`)
    }
    return lines.length > 0 ? `\n\n${lines.join('\n')}` : ''
  } catch {
    return ''
  }
}

async function sendBalance(ctx: Ctx) {
  const month = await recommendedMonth(ctx.userId)
  await generateRecurringFor(ctx.userId, month)
  await syncSubscriptionsFor(ctx.userId)
  await syncAutoPaidStatementsFor(ctx.userId)
  const balance = await getBalanceFor(ctx.userId, month)

  const start = parseStatementMonth(month)
  const end = new Date(start.getFullYear(), start.getMonth() + 1, 1)
  const [income, debit] = await Promise.all([
    prisma.incomeTransaction.aggregate({ where: { userId: ctx.userId, date: { gte: start, lt: end } }, _sum: { amount: true } }),
    prisma.debitTransaction.aggregate({ where: { userId: ctx.userId, date: { gte: start, lt: end } }, _sum: { amount: true } }),
  ])
  const lines = [
    `💰 <b>Saldo · ${formatMonthDisplay(start)}</b>`,
    '',
    `Saldo: <b>${money(balance.total.toString())}</b>`,
  ]
  if (balance.openBills.greaterThan(0.005)) lines.push(`<i>(já tirando ${money(balance.openBills.toString())} das faturas que faltam pagar)</i>`)
  lines.push('', `Neste mês: entrou ${money(income._sum.amount?.toString() || 0)} · saiu da conta ${money(debit._sum.amount?.toString() || 0)}`)
  if (balance.total.lessThan(0)) lines.push('', 'Tá no vermelho, hein. O Agiogato tá de olho. 👀')
  return ctx.tg.sendMessage(ctx.chatId, lines.join('\n'))
}

async function sendBills(ctx: Ctx) {
  await syncAutoPaidStatementsFor(ctx.userId)
  const cards = await prisma.card.findMany({ where: { userId: ctx.userId, ...CREDIT_CARDS }, orderBy: { createdAt: 'asc' } })
  if (cards.length === 0) return ctx.tg.sendMessage(ctx.chatId, 'Você não tem cartão de crédito no Cash.exe. Para ver a conta: /extrato')

  const blocks: string[] = ['💳 <b>Faturas</b>']
  for (const card of cards) {
    const month = getCurrentStatementMonthForCard(card.closingDay)
    const next = new Date(month.getFullYear(), month.getMonth() + 1, 1)
    const [total, paid, nextTotal] = await Promise.all([
      prisma.cardInstallment.aggregate({ where: { userId: ctx.userId, cardId: card.id, statementMonth: month }, _sum: { amount: true } }),
      prisma.cardPayment.aggregate({ where: { userId: ctx.userId, cardId: card.id, statementMonth: month }, _sum: { amount: true } }),
      prisma.cardInstallment.aggregate({ where: { userId: ctx.userId, cardId: card.id, statementMonth: next }, _sum: { amount: true } }),
    ])
    const totalValue = new DecimalJS(total._sum.amount?.toString() || 0)
    const open = DecimalJS.max(totalValue.minus(paid._sum.amount?.toString() || 0), 0)
    blocks.push([
      '',
      `<b>${esc(card.name)}</b> · fatura de ${formatMonthDisplay(month)}`,
      `Total ${money(totalValue)}${open.lessThan(totalValue) ? ` · falta pagar ${money(open)}` : ''}`,
      `Fecha ${dayMonth(getClosingDate(month, card.closingDay))} · vence ${dayMonth(getDueDate(month, card.closingDay, card.dueDay))}`,
      `Próxima (${formatMonthDisplay(next)}): ${money(nextTotal._sum.amount?.toString() || 0)} até agora`,
    ].join('\n'))
  }
  return ctx.tg.sendMessage(ctx.chatId, blocks.join('\n'))
}

async function sendWhoOwes(ctx: Ctx) {
  const month = await recommendedMonth(ctx.userId)
  const people = (await peopleOverviewFor(ctx.userId, month)).filter(person => Number(person.remainingThisMonth) > 0 || Number(person.totalOwed) > 0)
  if (people.length === 0) return ctx.tg.sendMessage(ctx.chatId, 'Ninguém te deve nada. O Agiogato está de folga. 😴')

  const lines = [`🐱💰 <b>Quem te deve · ${formatMonthDisplay(parseStatementMonth(month))}</b>`, '']
  for (const person of people.slice(0, 30)) {
    const parts = [`• <b>${esc(person.personName)}</b>`]
    if (Number(person.monthTotal) > 0) {
      parts.push(Number(person.remainingThisMonth) > 0 ? `falta ${money(person.remainingThisMonth)} este mês` : 'pagou o mês ✅')
    }
    if (person.weekly && Number(person.weekly.perWeek) > 0 && Number(person.remainingThisMonth) > 0) parts.push(`${money(person.weekly.perWeek)} por semana`)
    if (Number(person.totalOwed) > 0) parts.push(`deve ${money(person.totalOwed)} no total`)
    lines.push(parts.join(' · '))
  }
  return ctx.tg.sendMessage(ctx.chatId, lines.join('\n'))
}

async function sendWhatIOwe(ctx: Ctx) {
  const views = await myDebtsFor(ctx.userId)
  if (views.length === 0) return ctx.tg.sendMessage(ctx.chatId, 'Ninguém ligou sua conta em Cobranças, então não sei de dívida sua. 😇')

  const lines = ['🧾 <b>O que você deve</b>']
  for (const view of views) {
    lines.push('', `<b>Para ${esc(view.ownerName)}</b> · ${esc(view.monthLabel)}`)
    if (Number(view.monthTotal) > 0) {
      lines.push(Number(view.remainingThisMonth) > 0 ? `Falta ${money(view.remainingThisMonth)} este mês${view.deadline ? ` (até ${keyLabel(view.deadline).slice(0, 5)})` : ''}` : 'Mês pago ✅')
    }
    if (view.weekly && Number(view.weekly.perWeek) > 0 && Number(view.remainingThisMonth) > 0) lines.push(`${money(view.weekly.perWeek)} por semana`)
    lines.push(`No total: ${money(view.totalOwed)}`)
  }
  return ctx.tg.sendMessage(ctx.chatId, lines.join('\n'))
}
