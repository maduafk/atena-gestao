import test from 'node:test'
import assert from 'node:assert/strict'
import { buildWeeklyPlan, weekdaysBetween } from './weekly'

// Fatura de dezembro/2026 com fechamento dia 10: ciclo de 11/11 a 10/12.
const previousClosing = new Date(2026, 10, 10)
const closing = new Date(2026, 11, 10)

test('lista as quartas depois do fechamento anterior até o fechamento', () => {
  const dates = weekdaysBetween(previousClosing, closing, 3).map(d => d.getDate())
  assert.deepEqual(dates, [11, 18, 25, 2, 9])
})

test('no começo do ciclo divide o total por todas as quartas', () => {
  const plan = buildWeeklyPlan({ total: '500', paid: '0', previousClosing, closing, weekday: 3, today: new Date(2026, 10, 10) })
  assert.equal(plan.totalSlots, 5)
  assert.equal(plan.remainingSlots, 5)
  assert.equal(plan.perWeek, '100.00')
  assert.equal(plan.behind, '0.00')
})

test('recalcula com o que falta e as quartas que sobram', () => {
  // Hoje é quinta 26/11: já passaram 11, 18 e 25. Pagou 150 de 500.
  const plan = buildWeeklyPlan({ total: '500', paid: '150', previousClosing, closing, weekday: 3, today: new Date(2026, 10, 26) })
  assert.equal(plan.remainingSlots, 2)
  assert.equal(plan.remaining, '350.00')
  assert.equal(plan.perWeek, '175.00')
  // Sem pagamentos por data, as 3 quartas que passaram contam como sem pagamento
  assert.equal(plan.missedWeeks, 3)
  assert.equal(plan.missedWeekValue, '70.00')
  assert.equal(plan.behind, '210.00')
})

test('valor adicionado no meio do mês vai para as próximas semanas e não vira atraso', () => {
  // Plano de 1100 (220 por quarta). Pagou 11/11 e 18/11. Hoje é quinta 19/11 e entrou mais 300 no mês.
  const payments = [{ date: '2026-11-11', amount: '220' }, { date: '2026-11-18', amount: '220' }]
  const plan = buildWeeklyPlan({ total: '1400', paid: '440', previousClosing, closing, weekday: 3, today: new Date(2026, 10, 19), payments })
  assert.equal(plan.remaining, '960.00')
  assert.equal(plan.remainingSlots, 3)
  assert.equal(plan.perWeek, '320.00')
  assert.equal(plan.missedWeeks, 0)
  assert.equal(plan.behind, '0.00')
  assert.deepEqual(plan.slots.map(slot => slot.status), ['paid', 'paid', 'upcoming', 'upcoming', 'upcoming'])
})

test('semana que passou sem pagamento: marcar como paga não muda o valor das próximas', () => {
  // Pagou só 11/11. Hoje é quinta 26/11: 18 e 25 passaram sem pagamento. Faltam 800 para 4 semanas sem pagamento.
  const payments = [{ date: '2026-11-11', amount: '200' }]
  const plan = buildWeeklyPlan({ total: '1000', paid: '200', previousClosing, closing, weekday: 3, today: new Date(2026, 10, 26), payments })
  assert.equal(plan.missedWeeks, 2)
  assert.equal(plan.missedWeekValue, '200.00')
  assert.equal(plan.behind, '400.00')
  assert.equal(plan.perWeek, '400.00') // se não pagar as atrasadas, o que falta cai nas 2 quartas que sobram

  const marked = buildWeeklyPlan({
    total: '1000', paid: '600', previousClosing, closing, weekday: 3, today: new Date(2026, 10, 26),
    payments: [...payments, { date: '2026-11-18', amount: '200' }, { date: '2026-11-25', amount: '200' }],
  })
  assert.equal(marked.perWeek, plan.missedWeekValue)
  assert.equal(marked.missedWeeks, 0)
})

test('centavos que sobram ficam nas primeiras quartas e a soma fecha', () => {
  const plan = buildWeeklyPlan({ total: '100', paid: '0', previousClosing, closing, weekday: 3, today: new Date(2026, 10, 1) })
  const values = plan.slots.map(slot => Number(slot.suggested))
  assert.deepEqual(values, [20, 20, 20, 20, 20])
  const odd = buildWeeklyPlan({ total: '100.01', paid: '0', previousClosing, closing, weekday: 3, today: new Date(2026, 10, 1) })
  assert.equal(odd.slots[0].suggested, '20.01')
  const sum = odd.slots.reduce((total, slot) => total + Math.round(Number(slot.suggested) * 100), 0)
  assert.equal(sum, 10001)
})

test('a quarta de hoje ainda conta como data para pagar', () => {
  const plan = buildWeeklyPlan({ total: '200', paid: '0', previousClosing, closing, weekday: 3, today: new Date(2026, 11, 9) })
  assert.equal(plan.remainingSlots, 1)
  assert.equal(plan.slots[4].status, 'today')
  assert.equal(plan.perWeek, '200.00')
})

test('depois do fechamento o que falta vira um valor só', () => {
  const plan = buildWeeklyPlan({ total: '200', paid: '50', previousClosing, closing, weekday: 3, today: new Date(2026, 11, 15) })
  assert.equal(plan.remainingSlots, 0)
  assert.equal(plan.perWeek, '150.00')
})

test('pagar no dia não baixa o valor das próximas semanas', () => {
  // 880 em 4 quartas (18, 25, 2, 9) = 220 cada. Hoje é quarta 18/11 e já pagou os 220 de hoje.
  const plan = buildWeeklyPlan({
    total: '880', paid: '220', previousClosing: new Date(2026, 10, 11), closing, weekday: 3,
    today: new Date(2026, 10, 18), payments: [{ date: '2026-11-18', amount: '220' }],
  })
  assert.equal(plan.remainingSlots, 3)
  assert.equal(plan.perWeek, '220.00')
  assert.equal(plan.slots[0].status, 'paid')
  assert.deepEqual(plan.slots.slice(1).map(slot => slot.suggested), ['220.00', '220.00', '220.00'])
})

test('pagou adiantado na terça vale pela quarta; atrasado na quinta vale pela quarta que passou', () => {
  const early = buildWeeklyPlan({
    total: '880', paid: '220', previousClosing: new Date(2026, 10, 11), closing, weekday: 3,
    today: new Date(2026, 10, 17), payments: [{ date: '2026-11-17', amount: '220' }],
  })
  assert.equal(early.slots[0].status, 'paid')
  assert.equal(early.perWeek, '220.00')
  const late = buildWeeklyPlan({
    total: '880', paid: '220', previousClosing: new Date(2026, 10, 11), closing, weekday: 3,
    today: new Date(2026, 10, 19), payments: [{ date: '2026-11-19', amount: '220' }],
  })
  assert.equal(late.slots[0].status, 'paid')
  assert.equal(late.remainingSlots, 3)
  assert.equal(late.perWeek, '220.00')
})

test('pago a mais não dá valor negativo', () => {
  const plan = buildWeeklyPlan({ total: '100', paid: '120', previousClosing, closing, weekday: 3, today: new Date(2026, 10, 20) })
  assert.equal(plan.remaining, '0.00')
  assert.equal(plan.perWeek, '0.00')
})
