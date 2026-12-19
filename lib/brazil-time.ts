// Hoje no horário de Brasília. O servidor roda em UTC: sem isso o dia viraria às 21h.

export function brazilNow(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map(part => [part.type, part.value]),
  )
  return { today: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) }
}

export function brazilToday(now = new Date()) {
  return brazilNow(now).today
}

// ---------- contas com datas no formato YYYY-MM-DD ----------

export function keyToUtc(key: string) {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

export function utcToKey(date: Date) {
  return date.toISOString().slice(0, 10)
}

export function addDaysKey(key: string, days: number) {
  const date = keyToUtc(key)
  date.setUTCDate(date.getUTCDate() + days)
  return utcToKey(date)
}

export function daysBetween(from: string, to: string) {
  return Math.round((keyToUtc(to).getTime() - keyToUtc(from).getTime()) / 86_400_000)
}

/** Último dia do mês (YYYY-MM ou YYYY-MM-DD). */
export function monthEndKey(key: string) {
  const [y, m] = key.split('-').map(Number)
  return utcToKey(new Date(Date.UTC(y, m, 0)))
}

export function addMonthsKey(month: string, count: number) {
  const [y, m] = month.split('-').map(Number)
  return utcToKey(new Date(Date.UTC(y, m - 1 + count, 1))).slice(0, 7)
}

/** "05/01" */
export function shortDay(key: string) {
  return `${key.slice(8, 10)}/${key.slice(5, 7)}`
}

/** "hoje", "amanhã", "seg, 05/01" */
export function friendlyDay(key: string, today: string) {
  const days = daysBetween(today, key)
  if (days === 0) return 'hoje'
  if (days === 1) return 'amanhã'
  return `${['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][keyToUtc(key).getUTCDay()]}, ${shortDay(key)}`
}
