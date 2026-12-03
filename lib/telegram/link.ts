import { createHash, randomBytes } from 'crypto'

// Código de uso único para ligar a conta ao Telegram (vai no link t.me/<bot>?start=CÓDIGO).
// No banco fica só o hash; o código vale por pouco tempo e some depois de usado.

export const TELEGRAM_BOT_USERNAME = process.env.TELEGRAM_BOT_USERNAME || 'agiogato_bot'
export const LINK_TOKEN_MINUTES = 15

export function newLinkToken() {
  return randomBytes(24).toString('base64url') // 32 caracteres, só A-Z a-z 0-9 _ -
}

export function hashLinkToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export function isLinkTokenShape(token: string) {
  return /^[A-Za-z0-9_-]{32}$/.test(token)
}
