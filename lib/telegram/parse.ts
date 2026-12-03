import { normalizeText } from '@/lib/bank-import'

// Entende frases do dia a dia mandadas ao bot, como
// "comprei um tênis de 300 em 3x no nubank", "gastei 45,90 no ifood no débito", "entrou 1500 na conta".
// Não adivinha o que falta: o que não der para saber fica vazio e o bot pergunta.

export type EntryKind = 'card' | 'debit' | 'income'

export interface ParseCard {
  id: string
  name: string
}

export interface ParsedEntry {
  intent: 'entry' | 'bill_payment' | 'unknown'
  kind: EntryKind | null
  amount: string | null // "1234.56"
  installments: number | null // null = não disse
  wantsInstallments: boolean // disse "parcelado" sem dizer em quantas
  cardId: string | null
  date: string // YYYY-MM-DD
  description: string
}

interface Token {
  raw: string
  n: string
  used: boolean
}

const INCOME_WORDS_LIST = ['entrou', 'entrada', 'recebi', 'recebido', 'recebida', 'caiu', 'ganhei', 'salario', 'depositaram', 'depositou', 'rendeu', 'rendimento', 'reembolso', 'estorno']
const INCOME_WORDS = new Set(INCOME_WORDS_LIST)
const DEBIT_WORDS_LIST = ['debito', 'pix', 'boleto', 'dinheiro', 'transferi', 'especie']
const DEBIT_WORDS = new Set(DEBIT_WORDS_LIST)
const CARD_WORDS_LIST = ['credito', 'cartao', 'parcelado', 'parcelada', 'parcelei', 'parcelou']
const CARD_WORDS = new Set(CARD_WORDS_LIST)
const SPEND_WORDS_LIST = ['comprei', 'compra', 'gastei', 'gasto', 'paguei', 'pago', 'torrei']
const SPEND_WORDS = new Set(SPEND_WORDS_LIST)
const INSTALLMENT_WORDS = new Set(['vezes', 'vez', 'parcelas', 'parcela', 'x'])
const MONEY_SUFFIX_LIST = ['reais', 'real', 'conto', 'contos', 'pila', 'pilas', 'mangos']
const MONEY_SUFFIX = new Set(MONEY_SUFFIX_LIST)

// Palavras que somem da descrição em qualquer lugar da frase.
// "salário", "reembolso" e "boleto" ficam: dizem o que foi.
const KEEP_IN_DESCRIPTION = new Set(['salario', 'reembolso', 'estorno', 'rendimento', 'boleto'])
const DROP_ANYWHERE = new Set([
  ...INCOME_WORDS_LIST.concat(DEBIT_WORDS_LIST).filter(word => !KEEP_IN_DESCRIPTION.has(word)),
  ...CARD_WORDS_LIST, ...SPEND_WORDS_LIST, ...MONEY_SUFFIX_LIST,
  'r$', 'conta', 'hoje', 'ontem', 'anteontem', 'sem', 'juros', 'vista', 'avista',
])
// Palavras que só saem das pontas ("um tênis de" → "tênis", mas "capinha de celular" fica).
const DROP_EDGES = new Set([
  'um', 'uma', 'uns', 'umas', 'o', 'a', 'os', 'as', 'de', 'do', 'da', 'dos', 'das', 'no', 'na', 'nos', 'nas',
  'em', 'com', 'pelo', 'pela', 'por', 'pra', 'para', 'meu', 'minha', 'meus', 'minhas', 'e', 'foi', 'valor',
  'que', 'eu', 'me', 'mim', 'la', 'ai', 'aqui', 'tipo', 'uns', 'mais', 'menos', 'so', 'tudo', 'isso', 'esse', 'essa',
])

function pad(value: number) {
  return String(value).padStart(2, '0')
}

function dateKey(y: number, m: number, d: number) {
  return `${y}-${pad(m)}-${pad(d)}`
}

function shiftDays(today: string, days: number) {
  const [y, m, d] = today.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d + days))
  return dateKey(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
}

function validDay(y: number, m: number, d: number) {
  if (m < 1 || m > 12 || d < 1) return false
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate()
}

/** Valor em reais a partir do texto de um número ("1.234,56", "45,90", "45.90", "300"). */
export function parseMoney(text: string): number | null {
  const value = text.replace(/^r\$/i, '').trim()
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(value)) return Number(value.replace(/\./g, '').replace(',', '.'))
  if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(value) && value.split(',').length > 2) return Number(value.replace(/,/g, ''))
  if (/^\d+,\d{1,2}$/.test(value)) return Number(value.replace(',', '.'))
  if (/^\d+\.\d{1,2}$/.test(value)) return Number(value)
  if (/^\d+$/.test(value)) return Number(value)
  const k = value.match(/^(\d+(?:[.,]\d+)?)k$/)
  if (k) return Number(k[1].replace(',', '.')) * 1000
  return null
}

function cleanToken(raw: string) {
  return normalizeText(raw).replace(/^[^a-z0-9$]+/, '').replace(/[^a-z0-9%$]+$/, '')
}

/** Lê uma frase. `today` é a data de hoje (YYYY-MM-DD) no horário de Brasília. */
export function parseEntry(text: string, options: { today: string; cards: ParseCard[] }): ParsedEntry {
  const tokens: Token[] = text.trim().split(/\s+/).filter(Boolean).map(raw => ({ raw, n: cleanToken(raw), used: false }))
  const words = tokens.map(token => token.n)
  const has = (set: Set<string>) => words.some(word => set.has(word))
  const today = options.today
  const [ty, tm, td] = today.split('-').map(Number)

  // ---- data ----
  let date = today
  tokens.forEach((token, i) => {
    if (token.n === 'ontem') { date = shiftDays(today, -1); token.used = true }
    else if (token.n === 'anteontem') { date = shiftDays(today, -2); token.used = true }
    else if (token.n === 'hoje') token.used = true
    else if (token.n === 'dia' && /^\d{1,2}$/.test(tokens[i + 1]?.n || '')) {
      const day = Number(tokens[i + 1].n)
      let y = ty
      let m = tm
      if (day > td) { m -= 1; if (m === 0) { m = 12; y -= 1 } } // "dia 28" no dia 3: foi no mês passado
      if (validDay(y, m, day)) {
        date = dateKey(y, m, day)
        token.used = true
        tokens[i + 1].used = true
      }
    } else {
      const match = token.n.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/)
      if (match) {
        const day = Number(match[1])
        const month = Number(match[2])
        let year = match[3] ? Number(match[3].length === 2 ? `20${match[3]}` : match[3]) : ty
        if (!match[3] && dateKey(year, month, day) > today) year -= 1
        if (validDay(year, month, day)) {
          date = dateKey(year, month, day)
          token.used = true
        }
      }
    }
  })

  // ---- parcelas ----
  let installments: number | null = null
  const setInstallments = (value: number, ...used: Token[]) => {
    if (value >= 1 && value <= 48 && installments === null) {
      installments = value
      used.forEach(token => { token.used = true })
    }
  }
  tokens.forEach((token, i) => {
    if (token.used) return
    const compact = token.n.match(/^(\d{1,2})x$/)
    if (compact) {
      setInstallments(Number(compact[1]), token)
      if (installments !== null && tokens[i - 1]?.n === 'em') tokens[i - 1].used = true
      return
    }
    const next = tokens[i + 1]
    if (/^\d{1,2}$/.test(token.n) && next && INSTALLMENT_WORDS.has(next.n)) {
      setInstallments(Number(token.n), token, next)
      if (installments !== null && tokens[i - 1]?.n === 'em') tokens[i - 1].used = true
    }
  })
  tokens.forEach((token, i) => {
    if (token.n === 'avista' || (token.n === 'vista' && ['a', 'à'].includes(tokens[i - 1]?.n || ''))) {
      setInstallments(1, token)
      if (token.n === 'vista') tokens[i - 1].used = true
    }
  })
  const wantsInstallments = installments === null && words.some(word => ['parcelado', 'parcelada', 'parcelei', 'parcelou'].includes(word))

  // ---- cartão pelo nome ----
  let cardId: string | null = null
  const cardMatches = (start: number, nameWords: string[]) =>
    nameWords.every((word, offset) => tokens[start + offset] && !tokens[start + offset].used && tokens[start + offset].n === word)
  const byLength = [...options.cards].sort((a, b) => b.name.length - a.name.length)
  for (const card of byLength) {
    const nameWords = normalizeText(card.name).split(' ').map(cleanToken).filter(Boolean)
    if (nameWords.length === 0) continue
    for (let i = 0; i < tokens.length && !cardId; i++) {
      if (cardMatches(i, nameWords)) {
        cardId = card.id
        for (let k = 0; k < nameWords.length; k++) tokens[i + k].used = true
      }
    }
    if (cardId) break
  }
  if (!cardId) {
    // Só a primeira palavra do nome ("inter" para "Inter Black"), se só um cartão começar assim.
    for (const card of options.cards) {
      const first = cleanToken(normalizeText(card.name).split(' ')[0] || '')
      if (first.length < 3) continue
      const sameStart = options.cards.filter(other => cleanToken(normalizeText(other.name).split(' ')[0] || '') === first)
      if (sameStart.length !== 1) continue
      const index = tokens.findIndex(token => !token.used && token.n === first)
      if (index >= 0) {
        cardId = card.id
        tokens[index].used = true
        break
      }
    }
  }

  // ---- valor ----
  type Candidate = { value: number; strong: boolean; decimals: boolean; used: Token[] }
  const candidates: Candidate[] = []
  tokens.forEach((token, i) => {
    if (token.used) return
    let numberText = token.n
    const used = [token]
    let strong = false
    if (numberText === 'r$') {
      const next = tokens[i + 1]
      if (!next || next.used) return
      numberText = next.n
      used.push(next)
      strong = true
    } else if (numberText.startsWith('r$')) {
      numberText = numberText.slice(2)
      strong = true
    }
    let value = parseMoney(numberText)
    if (value === null) return
    const next = tokens[used.length === 2 ? i + 2 : i + 1]
    if (next && !next.used && next.n === 'mil') {
      value *= 1000
      used.push(next)
      strong = true
    }
    const after = tokens[i + used.length]
    if (after && !after.used && MONEY_SUFFIX.has(after.n)) {
      strong = true
      used.push(after)
    }
    candidates.push({ value, strong, decimals: /[.,]\d{1,2}$/.test(numberText), used })
  })
  candidates.sort((a, b) => Number(b.strong) - Number(a.strong) || Number(b.decimals) - Number(a.decimals) || b.value - a.value)
  const chosen = candidates.find(candidate => candidate.value > 0 && candidate.value < 1_000_000_000)
  let amount: string | null = null
  if (chosen) {
    amount = chosen.value.toFixed(2)
    chosen.used.forEach(token => { token.used = true })
  }

  // ---- tipo ----
  let kind: EntryKind | null = null
  if (has(INCOME_WORDS)) kind = 'income'
  else if (has(DEBIT_WORDS)) kind = 'debit'
  else if (has(CARD_WORDS) || cardId || (installments !== null && installments > 1) || wantsInstallments) kind = 'card'
  if (kind === 'income') { cardId = null; installments = null }
  if (kind === 'debit') { installments = null }

  const paysBill = words.includes('fatura') && words.some(word => ['paguei', 'pago', 'pagar', 'quitei'].includes(word))
  const looksLikeEntry = kind !== null || has(SPEND_WORDS) || amount !== null

  // ---- descrição: o que sobrou ----
  const rest = tokens.filter(token => !token.used && !DROP_ANYWHERE.has(token.n) && token.n !== '')
  while (rest.length && DROP_EDGES.has(rest[0].n)) rest.shift()
  while (rest.length && DROP_EDGES.has(rest[rest.length - 1].n)) rest.pop()
  let description = rest.map(token => token.raw.replace(/^[^0-9A-Za-zÀ-ÿ]+|[^0-9A-Za-zÀ-ÿ)]+$/g, '')).filter(Boolean).join(' ').slice(0, 120).trim()
  if (description) description = description.charAt(0).toUpperCase() + description.slice(1)

  return {
    intent: paysBill ? 'bill_payment' : looksLikeEntry ? 'entry' : 'unknown',
    kind,
    amount,
    installments,
    wantsInstallments,
    cardId,
    date,
    description,
  }
}
