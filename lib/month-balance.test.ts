import { test } from 'node:test'
import assert from 'node:assert/strict'
import DecimalJS from 'decimal.js'
import { runBalance, MonthFlow } from './month-balance'

const d = (n: number) => new DecimalJS(n)
const flow = (key: string, v: { income?: number; debit?: number; payments?: number; open?: number }): MonthFlow => ({
  key,
  income: d(v.income ?? 0),
  debit: d(v.debit ?? 0),
  payments: d(v.payments ?? 0),
  open: d(v.open ?? 0),
})

test('faturas antigas pagas sem receita não deixam o saldo negativo', () => {
  const r = runBalance([
    flow('2026-10', { payments: 30000 }),
    flow('2026-11', { payments: 24510.55 }),
    flow('2026-12', { open: 3639.02 }),
  ], '2026-12')
  assert.equal(r.previous.toNumber(), 0)
  assert.equal(r.total.toNumber(), -3639.02) // só o que falta pagar da fatura
  assert.equal(r.billFunding.toNumber(), 0)
})

test('o que foi pago neste mês sem receita aparece como dinheiro para a fatura', () => {
  const r = runBalance([flow('2026-12', { payments: 1000, open: 500 })], '2026-12')
  assert.equal(r.billFunding.toNumber(), 1000)
  assert.equal(r.total.toNumber(), -500)
})

test('com receita, a fatura sai da receita e só a diferença conta como entrada extra', () => {
  const r = runBalance([flow('2026-12', { income: 4000, debit: 500, payments: 4000 })], '2026-12')
  assert.equal(r.billFunding.toNumber(), 500)
  assert.equal(r.total.toNumber(), 0)
})

test('sobra de meses anteriores paga a fatura antes de contar entrada extra', () => {
  const r = runBalance([
    flow('2026-11', { income: 3000 }),
    flow('2026-12', { payments: 2000 }),
  ], '2026-12')
  assert.equal(r.previous.toNumber(), 3000)
  assert.equal(r.billFunding.toNumber(), 0)
  assert.equal(r.total.toNumber(), 1000)
  assert.equal(r.month.toNumber(), -2000)
})

test('fatura antiga que ficou sem pagar continua contando como dívida', () => {
  const r = runBalance([
    flow('2026-10', { payments: 100, open: 150 }),
    flow('2026-12', { income: 1000 }),
  ], '2026-12')
  assert.equal(r.previous.toNumber(), -150)
  assert.equal(r.total.toNumber(), 850)
})

test('gasto no débito sem receita continua negativo (não é fatura)', () => {
  const r = runBalance([flow('2026-11', { debit: 200, payments: 300 })], '2026-12')
  assert.equal(r.previous.toNumber(), -200)
  assert.equal(r.total.toNumber(), -200)
})

test('meses depois do escolhido não entram', () => {
  const r = runBalance([flow('2026-12', { income: 100 }), flow('2027-01', { open: 999 })], '2026-12')
  assert.equal(r.total.toNumber(), 100)
})
