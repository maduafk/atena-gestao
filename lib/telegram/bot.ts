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

type Awaiting = 'amount' | 'description' | 'kind' | 'card' | 'installments' | 'confirm'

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
}

interface Ctx {
  tg: Telegram
  chatId: number
  linkId: string
  userId: string
}

// ---------- datas no horário de Brasília ----------

export function brazilNow(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map(part => [part.type, part.value]),
  )
  return { today: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) }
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
  '• <i>comprei um tênis de 300 em 3x no nubank</i>',
  '• <i>gastei 45,90 no ifood no débito</i>',
  '• <i>paguei a luz 120 no pix ontem</i>',
  '• <i>entrou 1500 na conta</i>',
  '• <i>recebi 3 mil de salário dia 5</i>',
].join('\n')

const HELP = [
  'Me manda do seu jeito, que eu anoto:',
  EXAMPLES,
  '',
  'Sempre mostro o que entendi antes de salvar. Se faltar algo (cartão, parcelas), eu pergunto.',
  '',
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
  return prisma.card.findMany({ where: { userId }, select: { id: true, name: true, closingDay: true }, orderBy: { createdAt: 'asc' } })
}

async function recommendedMonth(userId: string) {
  const card = await prisma.card.findFirst({ where: { userId }, select: { closingDay: true }, orderBy: { createdAt: 'asc' } })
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
    return advance(ctx, { ...pending, amount: amount.toFixed(2) })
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
  const { today } = brazilNow()
  const cards = await userCards(ctx.userId)
  const parsed = parseEntry(sanitizeDescription(text), { today, cards })

  if (parsed.intent === 'bill_payment') {
    return ctx.tg.sendMessage(ctx.chatId, 'Pagamento de fatura eu ainda não anoto por aqui. 😿 A fatura vencida já vira paga sozinha, ou você marca no site, em Cartões.')
  }
  if (parsed.intent === 'unknown') {
    return ctx.tg.sendMessage(ctx.chatId, `Não entendi. 😿 Tenta assim:\n${EXAMPLES}\n\nOu /ajuda.`)
  }

  const pending: Pending = {
    nonce: randomBytes(4).toString('hex'),
    at: Date.now(),
    kind: parsed.kind,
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
  const cards = await userCards(ctx.userId)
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
      ...cards.map(card => [{ text: `💳 ${card.name}`, callback_data: `c:${n}:${card.id}` }]),
      [{ text: '🏦 Débito / Pix', callback_data: `k:${n}:debit` }, ...(noCards ? [] : [{ text: '💰 Entrou dinheiro', callback_data: `k:${n}:income` }])],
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
    text = `${summary(pending, cards)}\n\nSalvo?`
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
    lines.push('🏦 <b>Saída da conta</b> (débito, pix, boleto)')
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
      const cards = await userCards(link.userId)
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
    case 's':
      return saveEntry(ctx, link.id, pending, message.message_id)
  }
}

async function saveEntry(ctx: Ctx, linkId: string, pending: Pending, messageId: number) {
  if (pending.awaiting !== 'confirm' || !pending.amount || !pending.kind) return advance(ctx, pending, messageId)

  // Tira o pendente antes de salvar: dois toques no "Salvar" não lançam duas vezes.
  const claimed = await prisma.telegramLink.updateMany({
    where: { id: linkId, pending: { path: ['nonce'], equals: pending.nonce } },
    data: { pending: Prisma.DbNull },
  })
  if (claimed.count === 0) return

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
        data: { userId: ctx.userId, description, category, amount: new Decimal(pending.amount), date: parseLocalDate(pending.date) },
      })
      undoData = `u:d:${row.id}`
    } else {
      const row = await prisma.incomeTransaction.create({
        data: { userId: ctx.userId, description, category, amount: new Decimal(pending.amount), date: parseLocalDate(pending.date) },
      })
      undoData = `u:i:${row.id}`
    }
    const signoff = pending.kind === 'income' ? 'Dinheiro na conta, o Agiogato aprova. 🐱👍' : 'O Agiogato não esquece. 🐱💰'
    await ctx.tg.editMessage(ctx.chatId, messageId, `✅ <b>Anotado!</b>\n${text}\n\n${signoff}`, [[{ text: '↩️ Desfazer', callback_data: undoData }]])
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
  const cards = await prisma.card.findMany({ where: { userId: ctx.userId }, orderBy: { createdAt: 'asc' } })
  if (cards.length === 0) return ctx.tg.sendMessage(ctx.chatId, 'Você ainda não tem cartão no Cash.exe. Cadastre em <b>Cartões</b> no site.')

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
