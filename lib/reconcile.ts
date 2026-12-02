import { normalizeText } from './bank-import'

/** Uma linha de compra da fatura do banco (só saídas). */
export interface BillLine {
  id: string
  date: string // YYYY-MM-DD
  description: string
  amount: number
  installment: { current: number; total: number } | null
}

/** Uma parcela de empréstimo registrada no sistema para a mesma fatura. */
export interface LoanLine {
  id: string
  personName: string
  description: string
  amount: number
  purchaseDate: string // YYYY-MM-DD
  installmentNumber: number
  installments: number
}

const STOP_WORDS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'no', 'na', 'com', 'para', 'pra', 'compra', 'emprestimo', 'parcela'])

function tokens(text: string): Set<string> {
  return new Set(
    normalizeText(text)
      .replace(/[^a-z0-9 ]+/g, ' ')
      .split(/\s+/)
      .filter(word => word.length >= 3 && !STOP_WORDS.has(word) && !/^\d+$/.test(word))
  )
}

function daysBetween(a: string, b: string): number {
  const [ya, ma, da] = a.split('-').map(Number)
  const [yb, mb, db] = b.split('-').map(Number)
  return Math.abs(Date.UTC(ya, ma - 1, da) - Date.UTC(yb, mb - 1, db)) / 86_400_000
}

/**
 * Pontua o quanto uma linha da fatura parece ser aquele empréstimo.
 * Valor igual é obrigatório (diferença de até 1 centavo); depois contam parcela, data e nome.
 * Retorna null quando não pode ser.
 */
export function matchScore(line: BillLine, loan: LoanLine): number | null {
  if (Math.abs(line.amount - loan.amount) > 0.011) return null

  let score = 10
  const lineTotal = line.installment?.total ?? 1
  const lineCurrent = line.installment?.current ?? 1
  if (lineTotal === loan.installments && lineCurrent === loan.installmentNumber) score += 4
  else if (lineTotal !== loan.installments) score -= 3

  const days = daysBetween(line.date, loan.purchaseDate)
  if (days <= 1) score += 4
  else if (days <= 4) score += 2
  else if (days > 45) score -= 2

  const loanWords = tokens(`${loan.description} ${loan.personName}`)
  const lineWords = tokens(line.description)
  let shared = 0
  loanWords.forEach(word => {
    if (lineWords.has(word)) shared++
  })
  score += Math.min(shared, 3) * 2

  return score
}

/**
 * Liga cada empréstimo a no máximo uma linha da fatura, e cada linha a no máximo um empréstimo.
 * Escolhe primeiro os pares mais parecidos. Retorna loanId → lineId.
 */
export function suggestLinks(lines: BillLine[], loans: LoanLine[]): Record<string, string> {
  const pairs: { loanId: string; lineId: string; score: number }[] = []
  for (const loan of loans) {
    for (const line of lines) {
      const score = matchScore(line, loan)
      if (score !== null) pairs.push({ loanId: loan.id, lineId: line.id, score })
    }
  }
  pairs.sort((a, b) => b.score - a.score)

  const links: Record<string, string> = {}
  const usedLines = new Set<string>()
  for (const pair of pairs) {
    if (links[pair.loanId] || usedLines.has(pair.lineId)) continue
    links[pair.loanId] = pair.lineId
    usedLines.add(pair.lineId)
  }
  return links
}
