import test from 'node:test'
import assert from 'node:assert/strict'
import DecimalJS from 'decimal.js'
import { dailyAllowance, Flow } from './daily-allowance'
import { addDaysKey, addMonthsKey, brazilToday, daysBetween, monthEndKey } from './brazil-time'

const d = (value: DecimalJS.Value) => new DecimalJS(value)
const flow = (date: string, amount: number, label = 'x'): Flow => ({ date, amount: d(amount), label })

test('sem entrada marcada: divide até o fim do mês, já tirando as contas', () => {
  const result = dailyAllowance({ today: '2026-12-12', cash: d(1200), spentToday: d(0), flows: [flow('2026-12-20', -200)] })
  assert.equal(result.perDay.toFixed(2), '50.00') // 1000 em 20 dias
  assert.equal(result.until, '2026-12-31')
  assert.equal(result.days, 20)
  assert.equal(result.nextIncome, null)
})

test('com salário marcado: o dinheiro precisa durar até a véspera', () => {
  const result = dailyAllowance({ today: '2026-12-26', cash: d(500), spentToday: d(0), flows: [flow('2027-01-05', 3000, 'Salário'), flow('2027-01-10', -1200)] })
  assert.equal(result.until, '2027-01-04')
  assert.equal(result.days, 10)
  assert.equal(result.perDay.toFixed(2), '50.00')
  assert.equal(result.nextIncome?.label, 'Salário')
})

test('entrada pequena no meio não libera o dinheiro todo', () => {
  const result = dailyAllowance({ today: '2026-12-01', cash: d(600), spentToday: d(0), flows: [flow('2026-12-03', 10)] })
  assert.ok(result.perDay.lessThan(21))
})

test('conta grande antes do salário seguinte manda no valor', () => {
  // Salário dia 5, aluguel dia 10 leva quase tudo: gastar muito antes faria faltar.
  const result = dailyAllowance({ today: '2026-12-03', cash: d(900), spentToday: d(0), flows: [flow('2026-12-05', 1000), flow('2026-12-10', -1820)] })
  assert.equal(result.until, '2027-01-02') // o ciclo todo com 80 reais
  assert.ok(result.perDay.lessThan(3))
})

test('gasto de hoje sai do valor do dia, sem mudar a conta do dia', () => {
  const before = dailyAllowance({ today: '2026-12-12', cash: d(1000), spentToday: d(0), flows: [] })
  const after = dailyAllowance({ today: '2026-12-12', cash: d(970), spentToday: d(30), flows: [] })
  assert.equal(before.perDay.toFixed(2), after.perDay.toFixed(2))
  assert.equal(after.left.toFixed(2), '20.00')
})

test('faltando dinheiro: zero por dia e diz quanto falta', () => {
  const result = dailyAllowance({ today: '2026-12-12', cash: d(100), spentToday: d(0), flows: [flow('2026-12-15', -400)] })
  assert.equal(result.perDay.toFixed(2), '0.00')
  assert.equal(result.short.toFixed(2), '300.00')
})

test('fim do mês sem entrada marcada: conta pelo menos uma semana', () => {
  const result = dailyAllowance({ today: '2026-12-31', cash: d(700), spentToday: d(0), flows: [] })
  assert.equal(result.days, 7)
  assert.equal(result.perDay.toFixed(2), '100.00')
})

test('datas', () => {
  assert.equal(addDaysKey('2026-12-31', 1), '2027-01-01')
  assert.equal(monthEndKey('2028-02'), '2028-02-29')
  assert.equal(addMonthsKey('2026-11', 2), '2027-01')
  assert.equal(daysBetween('2026-12-30', '2027-01-02'), 3)
  // 23h de Brasília já é o dia seguinte em UTC.
  assert.equal(brazilToday(new Date('2026-12-20T02:00:00Z')), '2026-12-19')
})
