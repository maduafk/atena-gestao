import DecimalJS from 'decimal.js'

// Saldo de verdade mês a mês: dinheiro na conta menos o que ainda falta pagar das faturas.
// Fatura paga sem receita lançada para cobrir quer dizer que o dinheiro veio de algum lugar
// (salário não anotado, transferência...): essa diferença vira "entrou para pagar a fatura",
// em vez de deixar o saldo cada vez mais negativo.

export interface MonthFlow {
  key: string // YYYY-MM
  income: DecimalJS
  debit: DecimalJS
  payments: DecimalJS // pago nas faturas desse mês
  open: DecimalJS // o que ainda falta pagar das faturas desse mês
}

export interface BalanceResult {
  previous: DecimalJS // saldo no fim do mês anterior
  month: DecimalJS // quanto o saldo mudou neste mês
  total: DecimalJS // saldo no fim deste mês
  billFunding: DecimalJS // dinheiro que entrou neste mês só para pagar fatura
  openBills: DecimalJS // falta pagar (faturas até este mês)
}

const zero = () => new DecimalJS(0)

export function runBalance(flows: MonthFlow[], targetKey: string): BalanceResult {
  let cash = zero()
  let open = zero()
  let previous = zero()
  let billFunding = zero()

  const sorted = flows.filter(flow => flow.key <= targetKey).sort((a, b) => a.key.localeCompare(b.key))
  for (const flow of sorted) {
    if (flow.key === targetKey) previous = cash.minus(open)
    const beforeBills = cash.plus(flow.income).minus(flow.debit)
    const funding = DecimalJS.max(flow.payments.minus(DecimalJS.max(beforeBills, 0)), 0)
    cash = beforeBills.minus(flow.payments).plus(funding)
    open = open.plus(flow.open)
    if (flow.key === targetKey) billFunding = funding
  }
  if (!sorted.some(flow => flow.key === targetKey)) previous = cash.minus(open)

  const total = cash.minus(open)
  return { previous, month: total.minus(previous), total, billFunding, openBills: open }
}
