'use server'

import { prisma } from '@/lib/db'
import { verifySession } from '@/lib/auth'
import { Prisma } from '@prisma/client'
import { hashLinkToken, LINK_TOKEN_MINUTES, newLinkToken, TELEGRAM_BOT_USERNAME } from '@/lib/telegram/link'

// Ligar a conta ao bot do Telegram (o Agiogato). O site gera um link de uso único;
// a pessoa abre no Telegram, toca em "Começar" e o bot liga aquela conversa a esta conta.

export interface TelegramStatus {
  linked: boolean
  telegramName: string | null
  reminders: boolean
  botUsername: string
}

async function userId() {
  const session = await verifySession()
  if (!session) throw new Error('Não autorizado')
  return session.userId
}

export async function getTelegramStatus(): Promise<TelegramStatus> {
  const id = await userId()
  const link = await prisma.telegramLink.findUnique({ where: { userId: id } })
  return {
    linked: Boolean(link?.chatId),
    telegramName: link?.chatId ? link.telegramName : null,
    reminders: link?.reminders ?? true,
    botUsername: TELEGRAM_BOT_USERNAME,
  }
}

/** Link novo para ligar (o anterior deixa de valer). Vale por alguns minutos e uma vez só. */
export async function createTelegramLink(): Promise<{ url: string; expiresAt: string }> {
  const id = await userId()
  const token = newLinkToken()
  const expiresAt = new Date(Date.now() + LINK_TOKEN_MINUTES * 60_000)
  await prisma.telegramLink.upsert({
    where: { userId: id },
    create: { userId: id, linkTokenHash: hashLinkToken(token), linkTokenExpiresAt: expiresAt },
    update: { linkTokenHash: hashLinkToken(token), linkTokenExpiresAt: expiresAt },
  })
  return { url: `https://t.me/${TELEGRAM_BOT_USERNAME}?start=${token}`, expiresAt: expiresAt.toISOString() }
}

export async function unlinkTelegram() {
  const id = await userId()
  await prisma.telegramLink.updateMany({
    where: { userId: id },
    data: { chatId: null, linkedAt: null, pending: Prisma.DbNull, linkTokenHash: null, linkTokenExpiresAt: null },
  })
}

export async function setTelegramReminders(on: boolean) {
  const id = await userId()
  await prisma.telegramLink.updateMany({ where: { userId: id }, data: { reminders: Boolean(on) } })
}
