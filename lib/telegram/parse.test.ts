import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseEntry, parseMoney } from './parse'

const cards = [
  { id: 'nu', name: 'Nubank' },
  { id: 'inter', name: 'Inter Black' },
  { id: 'mp', name: 'Mercado Pago' },
]
const today = '2026-12-03'
const parse = (text: string) => parseEntry(text, { today, cards })

test('compra parcelada no cartão pelo nome', () => {
  const entry = parse('comprei um tênis de 300 parcelado em 3x no nubank')
  assert.equal(entry.intent, 'entry')
  assert.equal(entry.kind, 'card')
  assert.equal(entry.amount, '300.00')
  assert.equal(entry.installments, 3)
  assert.equal(entry.cardId, 'nu')
  assert.equal(entry.description, 'Tênis')
  assert.equal(entry.date, today)
})

test('parcelas escritas por extenso e valor com centavos', () => {
  const entry = parse('Comprei uma capinha de celular R$ 89,90 em 4 vezes no inter')
  assert.equal(entry.kind, 'card')
  assert.equal(entry.amount, '89.90')
  assert.equal(entry.installments, 4)
  assert.equal(entry.cardId, 'inter')
  assert.equal(entry.description, 'Capinha de celular')
})

test('débito e pix', () => {
  const ifood = parse('gastei 45,90 no ifood no débito')
  assert.equal(ifood.kind, 'debit')
  assert.equal(ifood.amount, '45.90')
  assert.equal(ifood.installments, null)
  assert.equal(ifood.description, 'Ifood')

  const luz = parse('paguei a luz 120 no pix ontem')
  assert.equal(luz.kind, 'debit')
  assert.equal(luz.amount, '120.00')
  assert.equal(luz.description, 'Luz')
  assert.equal(luz.date, '2026-12-02')
})

test('dinheiro que entrou', () => {
  const entry = parse('entrou 1.500,00 na minha conta')
  assert.equal(entry.kind, 'income')
  assert.equal(entry.amount, '1500.00')
  assert.equal(entry.description, '')

  const salario = parse('recebi 3 mil de salário dia 1')
  assert.equal(salario.kind, 'income')
  assert.equal(salario.amount, '3000.00')
  assert.equal(salario.description, 'Salário')
  assert.equal(salario.date, '2026-12-01')
})

test('sem forma de pagamento: tipo fica em aberto para perguntar', () => {
  const entry = parse('comprei pizza 80')
  assert.equal(entry.kind, null)
  assert.equal(entry.amount, '80.00')
  assert.equal(entry.description, 'Pizza')
})

test('parcelado sem dizer quantas vezes', () => {
  const entry = parse('comprei uma geladeira de 2500 parcelado')
  assert.equal(entry.kind, 'card')
  assert.equal(entry.installments, null)
  assert.equal(entry.wantsInstallments, true)
  assert.equal(entry.cardId, null)
  assert.equal(entry.description, 'Geladeira')
})

test('número da descrição não vira valor', () => {
  const entry = parse('comprei um iphone 15 por 5000 em 10x no mercado pago')
  assert.equal(entry.amount, '5000.00')
  assert.equal(entry.installments, 10)
  assert.equal(entry.cardId, 'mp')
  assert.equal(entry.description, 'Iphone 15')
})

test('dia de um mês que já passou e data com barra', () => {
  assert.equal(parse('comprei roupa 200 no nubank dia 28').date, '2026-11-28')
  assert.equal(parse('mercado 150 no débito 25/11').date, '2026-11-25')
})

test('pagar fatura e frase sem nada', () => {
  assert.equal(parse('paguei a fatura do nubank').intent, 'bill_payment')
  assert.equal(parse('oi tudo bem?').intent, 'unknown')
})

test('formatos de dinheiro', () => {
  assert.equal(parseMoney('1.234,56'), 1234.56)
  assert.equal(parseMoney('45,9'), 45.9)
  assert.equal(parseMoney('45.90'), 45.9)
  assert.equal(parseMoney('r$300'), 300)
  assert.equal(parseMoney('2k'), 2000)
  assert.equal(parseMoney('abc'), null)
})
