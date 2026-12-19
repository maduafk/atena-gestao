// Cartão de crédito, de débito ou os dois no mesmo plástico.
// Cartão só de débito não tem fatura: quem lida com fatura, parcela ou empréstimo usa CREDIT_CARDS no filtro.
export type CardKind = 'credit' | 'debit' | 'both'

export const CARD_KINDS: { value: CardKind; label: string }[] = [
  { value: 'credit', label: 'Crédito' },
  { value: 'debit', label: 'Débito' },
  { value: 'both', label: 'Os dois' },
]

export const CREDIT_CARDS = { kind: { not: 'debit' } }
export const DEBIT_CARDS = { kind: { not: 'credit' } }

export function toCardKind(value: string | null | undefined): CardKind {
  return value === 'debit' || value === 'both' ? value : 'credit'
}
