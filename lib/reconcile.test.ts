import test from 'node:test'
import assert from 'node:assert/strict'
import { BillLine, LoanLine, matchScore, suggestLinks } from './reconcile'

const line = (id: string, date: string, description: string, amount: number, installment: BillLine['installment'] = null): BillLine =>
  ({ id, date, description, amount, installment })
const loan = (id: string, personName: string, description: string, amount: number, purchaseDate: string, installmentNumber = 1, installments = 1): LoanLine =>
  ({ id, personName, description, amount, purchaseDate, installmentNumber, installments })

test('valor diferente nunca liga', () => {
  assert.equal(matchScore(line('a', '2026-11-10', 'Mercado Livre', 100), loan('x', 'Maria', 'tenis', 100.5, '2026-11-10')), null)
})

test('liga pelo valor, data e parcela, sem repetir linha', () => {
  const lines = [
    line('l1', '2026-11-03', 'Ifood', 45.9),
    line('l2', '2026-11-10', 'Mercadolivre Tenis', 120),
    line('l3', '2026-11-20', 'Posto Shell', 120),
    line('l4', '2026-08-15', 'Magazine Luiza', 250, { current: 4, total: 10 }),
  ]
  const loans = [
    loan('m1', 'Maria', 'Tênis Mercado Livre', 120, '2026-11-10'),
    loan('j1', 'João', 'Geladeira magazine', 250, '2026-08-15', 4, 10),
    loan('j2', 'João', 'Gasolina', 120, '2026-11-19'),
  ]
  const links = suggestLinks(lines, loans)
  assert.equal(links.m1, 'l2')
  assert.equal(links.j1, 'l4')
  assert.equal(links.j2, 'l3')
})

test('empréstimo sem linha correspondente fica sem ligação', () => {
  const links = suggestLinks([line('l1', '2026-11-03', 'Ifood', 45.9)], [loan('m1', 'Maria', 'Roupa', 80, '2026-11-05')])
  assert.equal(links.m1, undefined)
})
