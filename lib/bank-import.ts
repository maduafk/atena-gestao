// Lê extratos e faturas exportados pelos bancos (OFX e CSV) e devolve linhas padronizadas.
// Roda no navegador: o arquivo não sai do aparelho até você confirmar a importação.

export type Direction = 'out' | 'in'

export interface ParsedRow {
  date: string // YYYY-MM-DD
  description: string // texto como veio do banco, limpo
  baseDescription: string // sem o "Parcela 2/10"
  amount: string // valor positivo com 2 casas
  direction: Direction // out = gasto, in = entrada/pagamento/estorno
  installment: { current: number; total: number } | null
  externalId: string
}

export interface ParseResult {
  format: 'ofx' | 'nubank-fatura' | 'nubank-conta' | 'csv'
  rows: ParsedRow[]
  warnings: string[]
}

export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** Decodifica o arquivo tentando UTF-8 e caindo para Windows-1252 (comum em OFX de banco brasileiro). */
export function decodeBankFile(buffer: ArrayBuffer): string {
  const utf8 = new TextDecoder('utf-8').decode(buffer)
  if (!utf8.includes('�')) return utf8.replace(/^﻿/, '')
  try {
    return new TextDecoder('windows-1252').decode(buffer)
  } catch {
    return utf8
  }
}

/** Converte "1.234,56", "-1234.56", "R$ 1.234,56", "(12,00)" em número. */
export function parseMoney(raw: string): number | null {
  if (raw == null) return null
  let text = String(raw).trim()
  if (!text) return null
  let negative = false
  if (/^\(.*\)$/.test(text)) {
    negative = true
    text = text.slice(1, -1)
  }
  text = text.replace(/R\$|\s| /gi, '')
  if (text.endsWith('-')) {
    negative = true
    text = text.slice(0, -1)
  }
  if (text.startsWith('-')) {
    negative = !negative
    text = text.slice(1)
  } else if (text.startsWith('+')) {
    text = text.slice(1)
  }
  if (!/^[\d.,]+$/.test(text)) return null

  const lastComma = text.lastIndexOf(',')
  const lastDot = text.lastIndexOf('.')
  if (lastComma >= 0 && lastDot >= 0) {
    if (lastComma > lastDot) text = text.replace(/\./g, '').replace(',', '.')
    else text = text.replace(/,/g, '')
  } else if (lastComma >= 0) {
    text = text.replace(/\./g, '').replace(',', '.')
  } else if (lastDot >= 0 && /^\d{1,3}(\.\d{3})+$/.test(text)) {
    text = text.replace(/\./g, '')
  }

  const value = Number(text)
  if (!Number.isFinite(value)) return null
  return negative ? -value : value
}

/** Aceita dd/mm/aaaa, dd/mm/aa, dd-mm-aaaa, aaaa-mm-dd e aaaammdd (OFX). */
export function parseBankDate(raw: string): string | null {
  const text = String(raw || '').trim()
  let y: number, m: number, d: number
  let match = text.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (match) {
    ;[y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])]
  } else if ((match = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/))) {
    d = Number(match[1])
    m = Number(match[2])
    y = Number(match[3])
    if (y < 100) y += 2000
  } else if ((match = text.match(/^(\d{4})(\d{2})(\d{2})/))) {
    ;[y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])]
  } else {
    return null
  }
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null
  const date = new Date(y, m - 1, d)
  if (date.getMonth() !== m - 1) return null
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** Encontra "Parcela 2/10", "2/10" ou "PARC 02/10" na descrição. */
export function detectInstallment(description: string): { current: number; total: number; base: string } | null {
  const patterns = [
    /\s*[-–]?\s*parcela\s*(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})\s*$/i,
    /\s*[-–]?\s*parc\.?\s*(\d{1,2})\s*\/\s*(\d{1,2})\s*$/i,
    /\s+(\d{1,2})\s*\/\s*(\d{1,2})\s*$/,
  ]
  for (const pattern of patterns) {
    const match = description.match(pattern)
    if (!match) continue
    const current = Number(match[1])
    const total = Number(match[2])
    if (total < 2 || total > 48 || current < 1 || current > total) continue
    const base = description.slice(0, match.index).replace(/[\s\-–]+$/, '').trim() || description.trim()
    return { current, total, base }
  }
  return null
}

function hash(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

function cleanDescription(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 200)
}

function finishRows(
  raw: { date: string; description: string; value: number; fitId?: string }[],
  outIsNegative: boolean,
  source: string
): ParsedRow[] {
  const seen = new Map<string, number>()
  return raw.map(item => {
    const description = cleanDescription(item.description) || 'Sem descrição'
    const installment = detectInstallment(description)
    const direction: Direction = (item.value < 0) === outIsNegative ? 'out' : 'in'
    const amount = Math.abs(item.value).toFixed(2)
    const key = `${item.date}|${amount}|${direction}|${normalizeText(description)}`
    const count = (seen.get(key) || 0) + 1
    seen.set(key, count)
    const externalId = item.fitId
      ? `${source}:${item.fitId}`
      : `${source}:${hash(key)}${count > 1 ? `-${count}` : ''}`
    return {
      date: item.date,
      description,
      baseDescription: installment ? installment.base : description,
      amount,
      direction,
      installment: installment ? { current: installment.current, total: installment.total } : null,
      externalId,
    }
  })
}

// ---------- OFX ----------

function ofxTag(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i'))
  return match ? match[1].trim() : ''
}

export function parseOFX(text: string): ParseResult {
  const warnings: string[] = []
  const blocks = text.match(/<STMTTRN>[\s\S]*?(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>)/gi) || []
  const raw: { date: string; description: string; value: number; fitId?: string }[] = []
  for (const block of blocks) {
    const date = parseBankDate(ofxTag(block, 'DTPOSTED'))
    const value = parseMoney(ofxTag(block, 'TRNAMT'))
    const memo = ofxTag(block, 'MEMO')
    const name = ofxTag(block, 'NAME')
    const description = memo && name && !memo.includes(name) ? `${name} ${memo}` : memo || name
    if (!date || value === null || value === 0) {
      warnings.push(`Linha ignorada no OFX: ${description || 'sem descrição'}`)
      continue
    }
    raw.push({ date, description, value, fitId: ofxTag(block, 'FITID') || undefined })
  }
  const bankId = ofxTag(text, 'ACCTID') || ofxTag(text, 'BANKID') || 'ofx'
  return { format: 'ofx', rows: finishRows(raw, true, `ofx-${hash(bankId)}`), warnings }
}

// ---------- CSV ----------

export function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = []
  let current = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') {
        current += '"'
        i++
      } else if (char === '"') {
        quoted = false
      } else {
        current += char
      }
    } else if (char === '"') {
      quoted = true
    } else if (char === delimiter) {
      cells.push(current.trim())
      current = ''
    } else {
      current += char
    }
  }
  cells.push(current.trim())
  return cells
}

function detectDelimiter(lines: string[]): string {
  // Pode haver linhas de título antes do cabeçalho, então olha as primeiras 10 linhas
  // e escolhe o separador que mais aparece de forma consistente.
  const sample = lines.slice(0, 10)
  // ";" vem primeiro: em empate ganha, porque valores com vírgula decimal quebram o ","
  const candidates = [';', '\t', '|', ',']
  let best = ','
  let bestScore = 0
  for (const candidate of candidates) {
    const counts = sample.map(line => splitCsvLine(line, candidate).length).filter(count => count > 1)
    if (counts.length === 0) continue
    const frequency = new Map<number, number>()
    for (const count of counts) frequency.set(count, (frequency.get(count) || 0) + 1)
    const score = Math.max(...Array.from(frequency.values()))
    if (score > bestScore) {
      best = candidate
      bestScore = score
    }
  }
  return best
}

const DATE_HEADERS = ['data', 'date', 'dt', 'data lancamento', 'data da compra', 'data de lancamento', 'data movimento']
const DESC_HEADERS = ['descricao', 'description', 'title', 'titulo', 'historico', 'lancamento', 'estabelecimento', 'memo', 'detalhes', 'nome']
const AMOUNT_HEADERS = ['valor', 'amount', 'value', 'quantia', 'valor (r$)', 'valor r$', 'valor em r$']
const CREDIT_HEADERS = ['credito', 'entrada', 'entradas', 'creditos']
const DEBIT_HEADERS = ['debito', 'saida', 'saidas', 'debitos']
const ID_HEADERS = ['identificador', 'id', 'fitid', 'codigo', 'documento', 'n documento']

function findColumn(headers: string[], names: string[]): number {
  const exact = headers.findIndex(header => names.includes(header))
  if (exact >= 0) return exact
  return headers.findIndex(header => names.some(name => header.startsWith(name)))
}

export function parseCSV(text: string): ParseResult {
  const warnings: string[] = []
  const lines = text.split(/\r?\n/).filter(line => line.trim().length > 0)
  if (lines.length === 0) return { format: 'csv', rows: [], warnings: ['Arquivo vazio'] }

  const delimiter = detectDelimiter(lines)

  // Alguns bancos colocam linhas de título antes do cabeçalho: procura a primeira linha com "data".
  let headerIndex = lines.findIndex(line => {
    const cells = splitCsvLine(line, delimiter).map(normalizeText)
    return findColumn(cells, DATE_HEADERS) >= 0 && (findColumn(cells, AMOUNT_HEADERS) >= 0 || findColumn(cells, DEBIT_HEADERS) >= 0)
  })
  if (headerIndex < 0) headerIndex = 0

  const headers = splitCsvLine(lines[headerIndex], delimiter).map(normalizeText)
  const dateCol = findColumn(headers, DATE_HEADERS)
  const descCol = findColumn(headers, DESC_HEADERS)
  const amountCol = findColumn(headers, AMOUNT_HEADERS)
  const creditCol = findColumn(headers, CREDIT_HEADERS)
  const debitCol = findColumn(headers, DEBIT_HEADERS)
  const idCol = findColumn(headers, ID_HEADERS)

  if (dateCol < 0 || (amountCol < 0 && debitCol < 0 && creditCol < 0)) {
    return {
      format: 'csv',
      rows: [],
      warnings: ['Não achei as colunas de data e valor. O arquivo precisa ter um cabeçalho como "Data;Descrição;Valor".'],
    }
  }

  // Nubank fatura: date,title,amount com compras positivas. Nubank conta: Data,Valor,Identificador,Descrição.
  const isNubankFatura = headers.join(',') === 'date,title,amount'
  const isNubankConta = headers[0] === 'data' && headers[1] === 'valor' && headers[2] === 'identificador'
  const format: ParseResult['format'] = isNubankFatura ? 'nubank-fatura' : isNubankConta ? 'nubank-conta' : 'csv'

  const raw: { date: string; description: string; value: number; fitId?: string }[] = []
  for (const line of lines.slice(headerIndex + 1)) {
    const cells = splitCsvLine(line, delimiter)
    const date = parseBankDate(cells[dateCol] || '')
    let value: number | null = null
    if (amountCol >= 0) {
      value = parseMoney(cells[amountCol] || '')
    } else {
      const credit = creditCol >= 0 ? parseMoney(cells[creditCol] || '') : null
      const debit = debitCol >= 0 ? parseMoney(cells[debitCol] || '') : null
      if (debit) value = -Math.abs(debit)
      else if (credit) value = Math.abs(credit)
    }
    const description = descCol >= 0 ? cells[descCol] || '' : cells.filter((_, i) => i !== dateCol && i !== amountCol).join(' ')
    if (!date || value === null || value === 0) {
      if (cells.some(cell => cell.length > 0)) warnings.push(`Linha ignorada: ${line.slice(0, 80)}`)
      continue
    }
    raw.push({ date, description, value, fitId: idCol >= 0 && cells[idCol] ? cells[idCol] : undefined })
  }

  return {
    format,
    rows: finishRows(raw, !isNubankFatura, format),
    warnings,
  }
}

export function parseBankFile(fileName: string, text: string): ParseResult {
  const looksLikeOfx = /\.(ofx|qfx)$/i.test(fileName) || /<OFX>|OFXHEADER/i.test(text.slice(0, 2000))
  return looksLikeOfx ? parseOFX(text) : parseCSV(text)
}

/** Pagamento da fatura feito pela conta: importar como débito contaria duas vezes. */
export function looksLikeCardBillPayment(description: string): boolean {
  const text = normalizeText(description)
  return /pagamento (de )?fatura|pgto fatura|pag fatura|fatura (do )?cartao|pagamento cartao|pagamento recebido/.test(text)
}
