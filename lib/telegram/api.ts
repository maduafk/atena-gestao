// Cliente mínimo da Bot API do Telegram (só o que o bot usa). Roda no servidor, nunca no navegador.

export interface TgUser {
  id: number
  first_name?: string
  username?: string
}

export interface TgChat {
  id: number
  type: 'private' | 'group' | 'supergroup' | 'channel'
}

export interface TgMessage {
  message_id: number
  from?: TgUser
  chat: TgChat
  text?: string
}

export interface TgCallbackQuery {
  id: string
  from: TgUser
  message?: TgMessage
  data?: string
}

export interface TgUpdate {
  update_id: number
  message?: TgMessage
  callback_query?: TgCallbackQuery
}

export interface InlineButton {
  text: string
  callback_data: string
}

export type Keyboard = InlineButton[][]

export class TelegramError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

export function createTelegram(token: string) {
  const base = `https://api.telegram.org/bot${token}`

  async function call<T>(method: string, body: Record<string, unknown>, timeoutMs = 20_000): Promise<T> {
    const response = await fetch(`${base}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
    const data = (await response.json().catch(() => null)) as { ok: boolean; result?: T; description?: string } | null
    // A mensagem de erro nunca leva o endereço (que tem a chave do bot).
    if (!data?.ok) throw new TelegramError(`${method}: ${data?.description || response.status}`, response.status)
    return data.result as T
  }

  return {
    getUpdates: (offset: number, timeout = 50) =>
      call<TgUpdate[]>('getUpdates', { offset, timeout, allowed_updates: ['message', 'callback_query'] }, (timeout + 15) * 1000),
    sendMessage: (chatId: number | string, text: string, keyboard?: Keyboard) =>
      call<TgMessage>('sendMessage', {
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
        ...(keyboard ? { reply_markup: { inline_keyboard: keyboard } } : {}),
      }),
    editMessage: (chatId: number | string, messageId: number, text: string, keyboard?: Keyboard) =>
      call<unknown>('editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        text,
        parse_mode: 'HTML',
        link_preview_options: { is_disabled: true },
        reply_markup: { inline_keyboard: keyboard ?? [] },
      }),
    answerCallback: (id: string, text?: string) => call<unknown>('answerCallbackQuery', { callback_query_id: id, ...(text ? { text } : {}) }),
    setMyCommands: (commands: { command: string; description: string }[]) => call<unknown>('setMyCommands', { commands }),
    deleteWebhook: () => call<unknown>('deleteWebhook', { drop_pending_updates: false }),
  }
}

export type Telegram = ReturnType<typeof createTelegram>

/** Texto do usuário dentro de mensagem com HTML. */
export function esc(text: string) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
