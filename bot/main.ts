// Agiogato: o bot do Cash.exe no Telegram. Roda no servidor ao lado do app (docker compose, serviço "bot").
// Busca as mensagens no Telegram (long polling): nenhuma porta fica aberta e nada chega de fora.
import { prisma } from '@/lib/db'
import { createTelegram, TelegramError } from '@/lib/telegram/api'
import { BOT_COMMANDS, handleUpdate } from '@/lib/telegram/bot'
import { runReminders } from '@/lib/telegram/reminders'

const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim()
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
let stopping = false

function logError(where: string, error: unknown) {
  // Só a mensagem do erro: nada do que a pessoa escreveu vai para o log.
  console.error(`[bot] ${where}:`, error instanceof Error ? error.message : String(error))
}

async function main() {
  if (!token) {
    console.log('[bot] TELEGRAM_BOT_TOKEN vazio no deploy/.env: o bot fica parado.')
    setInterval(() => undefined, 2 ** 31 - 1)
    return
  }
  const tg = createTelegram(token)

  // Começa só quando o banco já tem a tabela (as migrações rodam quando o app sobe).
  for (;;) {
    try {
      await prisma.telegramLink.count()
      break
    } catch (error) {
      logError('esperando o banco', error)
      await wait(10_000)
    }
  }

  await tg.deleteWebhook().catch(error => logError('deleteWebhook', error))
  await tg.setMyCommands(BOT_COMMANDS).catch(error => logError('setMyCommands', error))
  console.log('[bot] Agiogato no ar.')

  const reminders = () => runReminders(tg).catch(error => logError('lembretes', error))
  setTimeout(reminders, 30_000)
  setInterval(reminders, 10 * 60_000)

  let offset = 0
  while (!stopping) {
    try {
      const updates = await tg.getUpdates(offset, 50)
      for (const update of updates) {
        offset = update.update_id + 1
        try {
          await handleUpdate(tg, update)
        } catch (error) {
          logError('mensagem', error)
        }
      }
    } catch (error) {
      if (stopping) break
      logError('getUpdates', error)
      // 409: outro bot com a mesma chave está buscando mensagens. 401: chave errada ou trocada no @BotFather.
      const status = error instanceof TelegramError ? error.status : 0
      await wait(status === 401 ? 60_000 : status === 409 ? 30_000 : 5_000)
    }
  }
}

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    stopping = true
    prisma.$disconnect().finally(() => process.exit(0))
  })
}

main().catch(error => {
  logError('parou', error)
  process.exit(1)
})
