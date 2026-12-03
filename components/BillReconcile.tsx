'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import Card, { EmptyState } from '@/components/ui/Card'
import Button from '@/components/ui/Button'
import { decodeBankFile, looksLikeCardBillPayment, normalizeText, parseBankFile } from '@/lib/bank-import'
import { guessCategory } from '@/lib/categorize'
import { BillLine, suggestLinks } from '@/lib/reconcile'
import { getBillLoans, BillLoansResult } from '@/lib/actions/reconcile'
import { checkImport } from '@/lib/actions/import'
import { formatCurrency, formatMonthDisplay, formatStatementMonth, getCurrentStatementMonthForCard, parseStatementMonth } from '@/lib/utils'

interface CardOption {
  id: string
  name: string
  closingDay: number
}

interface Line extends BillLine {
  category: string
}

interface Credit {
  id: string
  date: string
  description: string
  amount: number
}

type Tab = 'summary' | 'loans' | 'lines'
type LineFilter = 'all' | 'mine' | 'others'

const MINE = ''

function shortDate(key: string) {
  const [y, m, d] = key.split('-')
  return `${d}/${m}/${y.slice(2)}`
}

const money = (value: number) => Number(value.toFixed(2))
const sum = (values: number[]) => money(values.reduce((total, value) => total + value, 0))

function isBillPayment(description: string) {
  const text = normalizeText(description)
  return looksLikeCardBillPayment(description) || /pagamento (recebido|efetuado|de fatura)|pgto|pag fatura/.test(text)
}

export default function BillReconcile({ cards, initialMonth, initialCardId, onRemove }: { cards: CardOption[]; initialMonth?: string; initialCardId?: string; onRemove?: () => void }) {
  const [cardId, setCardId] = useState(initialCardId || cards[0]?.id || '')
  const selectedCard = cards.find(card => card.id === cardId)
  const [statementMonth, setStatementMonth] = useState(() =>
    initialMonth || (selectedCard ? formatStatementMonth(getCurrentStatementMonthForCard(selectedCard.closingDay)) : formatStatementMonth(new Date()))
  )
  const [fileName, setFileName] = useState('')
  const [lines, setLines] = useState<Line[]>([])
  const [credits, setCredits] = useState<Credit[]>([])
  const [paymentsIgnored, setPaymentsIgnored] = useState(0)
  const [data, setData] = useState<BillLoansResult | null>(null)
  const [links, setLinks] = useState<Record<string, string>>({}) // empréstimo → linha
  const [manual, setManual] = useState<Record<string, string>>({}) // linha → pessoa (marcado na mão)
  const [tab, setTab] = useState<Tab>('summary')
  const [lineFilter, setLineFilter] = useState<LineFilter>('all')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)

  const loadLoans = async (nextCardId: string, month: string, currentLines: Line[]) => {
    const result = await getBillLoans(nextCardId, month)
    setData(result)
    setLinks(suggestLinks(currentLines, result.loans))
  }

  const handleFile = async (file: File) => {
    setBusy(true)
    setError(null)
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('Arquivo grande demais (máximo 5 MB).')
      const parsed = parseBankFile(file.name, decodeBankFile(await file.arrayBuffer()))
      if (parsed.rows.length === 0) throw new Error(parsed.warnings[0] || 'Não encontrei lançamentos nesse arquivo.')
      if (parsed.rows.length > 1000) throw new Error('O arquivo tem mais de 1000 lançamentos.')

      const outs = parsed.rows.filter(row => row.direction === 'out')
      const ins = parsed.rows.filter(row => row.direction === 'in')

      // Categoria: primeiro o que você já usou antes para essa descrição, depois as regras.
      let history: (string | null)[] = []
      try {
        const checks = await checkImport({ kind: 'card', cardId, statementMonth }, outs.map(row => ({ ...row })))
        history = checks.map(check => check.historyCategory)
      } catch {
        history = []
      }

      const nextLines: Line[] = outs.map((row, index) => ({
        id: `${row.externalId}-${index}`,
        date: row.date,
        description: row.installment ? row.baseDescription : row.description,
        amount: Number(row.amount),
        installment: row.installment,
        category: history[index] || guessCategory(row.baseDescription),
      }))
      const payments = ins.filter(row => isBillPayment(row.description))
      setCredits(ins.filter(row => !isBillPayment(row.description)).map((row, index) => ({
        id: `${row.externalId}-c${index}`,
        date: row.date,
        description: row.description,
        amount: Number(row.amount),
      })))
      setPaymentsIgnored(payments.length)
      setLines(nextLines)
      setManual({})
      setFileName(file.name)
      setTab('summary')
      await loadLoans(cardId, statementMonth, nextLines)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui ler o arquivo')
    } finally {
      setBusy(false)
    }
  }

  const changeTarget = async (nextCardId: string, month: string) => {
    setCardId(nextCardId)
    setStatementMonth(month)
    if (lines.length === 0) return
    setBusy(true)
    setError(null)
    try {
      await loadLoans(nextCardId, month, lines)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao buscar empréstimos')
    } finally {
      setBusy(false)
    }
  }

  const loans = useMemo(() => data?.loans ?? [], [data])
  const lineById = useMemo(() => new Map(lines.map(line => [line.id, line])), [lines])
  const loanByLine = useMemo(() => {
    const map = new Map<string, (typeof loans)[number]>()
    for (const item of loans) {
      const lineId = links[item.id]
      if (lineId) map.set(lineId, item)
    }
    return map
  }, [links, loans])

  const totals = useMemo(() => {
    const purchases = sum(lines.map(line => line.amount))
    const refunds = sum(credits.map(credit => credit.amount))
    const bill = money(purchases - refunds)
    const loansTotal = sum(loans.map(item => item.amount))
    const manualLines = lines.filter(line => manual[line.id] && !loanByLine.has(line.id))
    const manualTotal = sum(manualLines.map(line => line.amount))
    const mine = money(bill - loansTotal - manualTotal)
    const myLines = lines.filter(line => !loanByLine.has(line.id) && !manual[line.id])
    const notFound = loans.filter(item => !links[item.id])

    const people = new Map<string, { registered: number; marked: number; count: number }>()
    for (const item of loans) {
      const entry = people.get(item.personName) || { registered: 0, marked: 0, count: 0 }
      entry.registered += item.amount
      entry.count++
      people.set(item.personName, entry)
    }
    for (const line of manualLines) {
      const name = manual[line.id]
      const entry = people.get(name) || { registered: 0, marked: 0, count: 0 }
      entry.marked += line.amount
      entry.count++
      people.set(name, entry)
    }

    const categories = new Map<string, { amount: number; count: number }>()
    for (const line of myLines) {
      const entry = categories.get(line.category) || { amount: 0, count: 0 }
      entry.amount += line.amount
      entry.count++
      categories.set(line.category, entry)
    }

    return {
      purchases,
      refunds,
      bill,
      loansTotal,
      manualTotal,
      mine,
      myLines,
      myLinesTotal: sum(myLines.map(line => line.amount)),
      notFound,
      notFoundTotal: sum(notFound.map(item => item.amount)),
      people: Array.from(people.entries())
        .map(([name, entry]) => ({ name, registered: money(entry.registered), marked: money(entry.marked), total: money(entry.registered + entry.marked), count: entry.count }))
        .sort((a, b) => b.total - a.total),
      categories: Array.from(categories.entries())
        .map(([category, entry]) => ({ category, amount: money(entry.amount), count: entry.count }))
        .sort((a, b) => b.amount - a.amount),
    }
  }, [lines, credits, loans, manual, loanByLine, links])

  const ownerOf = (line: Line) => loanByLine.get(line.id)?.personName ?? manual[line.id] ?? MINE

  const visibleLines = lines.filter(line => {
    if (lineFilter === 'all') return true
    const owner = ownerOf(line)
    return lineFilter === 'mine' ? owner === MINE : owner !== MINE
  })

  const linkLoan = (loanId: string, lineId: string) => {
    setLinks(current => {
      const next = { ...current }
      // uma linha só pode estar ligada a um empréstimo
      for (const [otherLoan, otherLine] of Object.entries(next)) {
        if (otherLine === lineId && otherLoan !== loanId) delete next[otherLoan]
      }
      if (lineId) next[loanId] = lineId
      else delete next[loanId]
      return next
    })
    if (lineId) setManual(current => {
      const next = { ...current }
      delete next[lineId]
      return next
    })
  }

  const exportExcel = async () => {
    if (!data) return
    setExporting(true)
    try {
      const XLSX = await import('xlsx')
      const workbook = XLSX.utils.book_new()
      const title = `Fatura ${data.cardName} - ${formatMonthDisplay(parseStatementMonth(data.statementMonth))}`

      const summary = XLSX.utils.aoa_to_sheet([
        [title],
        [],
        ['Compras na fatura', totals.purchases],
        ['(-) Estornos e créditos', totals.refunds],
        ['Total da fatura', totals.bill],
        ['(-) Empréstimos registrados', totals.loansTotal],
        ['(-) Marcados como de outra pessoa', totals.manualTotal],
        ['= Seu gasto', totals.mine],
        [],
        ['Empréstimos não achados no arquivo', totals.notFound.length, totals.notFoundTotal],
      ])
      summary['!cols'] = [{ wch: 36 }, { wch: 16 }, { wch: 14 }]
      XLSX.utils.book_append_sheet(workbook, summary, 'Resumo')

      const people = XLSX.utils.json_to_sheet(totals.people.map(person => ({
        Pessoa: person.name,
        'Empréstimos registrados': person.registered,
        'Marcado na fatura': person.marked,
        Total: person.total,
        Itens: person.count,
      })))
      people['!cols'] = [{ wch: 24 }, { wch: 22 }, { wch: 18 }, { wch: 14 }, { wch: 8 }]
      XLSX.utils.book_append_sheet(workbook, people, 'Por pessoa')

      const loanSheet = XLSX.utils.json_to_sheet(loans.map(item => {
        const line = links[item.id] ? lineById.get(links[item.id]) : undefined
        return {
          Pessoa: item.personName,
          Empréstimo: item.description,
          Parcela: item.installments > 1 ? `${item.installmentNumber}/${item.installments}` : '',
          Valor: item.amount,
          'Achado na fatura': line ? 'Sim' : 'Não',
          'Linha da fatura': line ? `${shortDate(line.date)} ${line.description}` : '',
        }
      }))
      loanSheet['!cols'] = [{ wch: 20 }, { wch: 32 }, { wch: 9 }, { wch: 12 }, { wch: 16 }, { wch: 44 }]
      XLSX.utils.book_append_sheet(workbook, loanSheet, 'Empréstimos')

      const lineSheet = XLSX.utils.json_to_sheet(lines.map(line => ({
        Data: shortDate(line.date),
        Descrição: line.description,
        Parcela: line.installment ? `${line.installment.current}/${line.installment.total}` : '',
        Categoria: ownerOf(line) === MINE ? line.category : 'Empréstimos',
        Valor: line.amount,
        'De quem': ownerOf(line) || 'Meu',
      })))
      lineSheet['!cols'] = [{ wch: 10 }, { wch: 44 }, { wch: 9 }, { wch: 24 }, { wch: 12 }, { wch: 20 }]
      if (lines.length > 0) lineSheet['!autofilter'] = { ref: `A1:F${lines.length + 1}` }
      XLSX.utils.book_append_sheet(workbook, lineSheet, 'Lançamentos')

      XLSX.writeFile(workbook, `conferencia-${data.cardName.replace(/[^\w-]+/g, '_')}-${data.statementMonth}.xlsx`)
    } finally {
      setExporting(false)
    }
  }

  if (cards.length === 0) {
    return <Card><EmptyState title="Nenhum cartão cadastrado" text="Cadastre o cartão primeiro para conferir a fatura dele." /></Card>
  }

  const maxCategory = totals.categories[0]?.amount || 0

  return (
    <div className="space-y-5">
      <Card>
        <div className="grid sm:grid-cols-3 gap-3 items-end">
          <label className="block text-sm font-medium text-stone-700 dark:text-stone-300">
            Cartão
            <select
              className="field mt-1.5"
              value={cardId}
              disabled={busy}
              onChange={(e) => {
                const next = cards.find(card => card.id === e.target.value)
                changeTarget(e.target.value, next ? formatStatementMonth(getCurrentStatementMonthForCard(next.closingDay)) : statementMonth)
              }}
            >
              {cards.map(card => <option key={card.id} value={card.id}>{card.name}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium text-stone-700 dark:text-stone-300">
            Fatura de
            <input
              type="month"
              className="field mt-1.5"
              value={statementMonth}
              disabled={busy}
              onChange={(e) => e.target.value && changeTarget(cardId, e.target.value)}
            />
          </label>
          <label className={`flex items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-2.5 text-sm font-medium cursor-pointer border-stone-300 dark:border-neutral-700 text-stone-700 dark:text-stone-200 ${busy ? 'opacity-60' : 'hover:border-primary-400 hover:bg-primary-50/40 dark:hover:bg-primary-950/20'}`}>
            <svg className="h-5 w-5 text-stone-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" /></svg>
            <span className="truncate">{busy ? 'Lendo…' : fileName || 'Escolher CSV ou OFX da fatura'}</span>
            <input
              type="file"
              accept=".ofx,.qfx,.csv,.txt,text/csv"
              className="sr-only"
              disabled={busy || !cardId}
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) handleFile(file)
                e.target.value = ''
              }}
            />
          </label>
        </div>
        <div className="mt-3 flex items-start justify-between gap-3">
          <p className="text-xs text-stone-500 dark:text-stone-400">
            Só confere: nada aqui é salvo no sistema. Para lançar as compras da fatura, use <Link href="/import" className="text-primary-600 dark:text-primary-400 font-medium">Importar extrato</Link>.
          </p>
          {onRemove && (
            <button type="button" onClick={onRemove} className="shrink-0 text-xs text-stone-400 hover:text-rose-600 dark:hover:text-rose-400">Tirar este cartão</button>
          )}
        </div>
      </Card>

      {error && <div className="rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 p-3 text-sm text-rose-700 dark:text-rose-300">{error}</div>}

      {lines.length > 0 && data && (
        <>
          {/* Conta principal */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Stat label="Total da fatura" value={totals.bill} hint={`${lines.length} compras${totals.refunds > 0 ? ` · ${formatCurrency(totals.refunds)} de estornos` : ''}`} />
            <Stat label="Empréstimos registrados" value={-totals.loansTotal} hint={`${loans.length} item(ns) · ${totals.people.filter(p => p.registered > 0).length} pessoa(s)`} tone="text-amber-600 dark:text-amber-400" />
            <Stat label="Marcados por você" value={-totals.manualTotal} hint="Compras de outra pessoa sem empréstimo registrado" tone="text-amber-600 dark:text-amber-400" />
            <Stat label="Seu gasto" value={totals.mine} hint={`${totals.bill > 0 ? Math.round((totals.mine / totals.bill) * 100) : 0}% da fatura`} tone="text-primary-700 dark:text-primary-300" strong />
          </div>

          {Math.abs(totals.bill - data.systemTotal) < 0.01 ? (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/30 p-3 text-sm text-emerald-800 dark:text-emerald-300">
              O arquivo bate com o que está lançado no {data.cardName} ({formatCurrency(data.systemTotal)}).
            </div>
          ) : (
            <div className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 p-3 text-sm text-amber-800 dark:text-amber-300">
              No sistema essa fatura do {data.cardName} está com {formatCurrency(data.systemTotal)}: o arquivo tem{' '}
              <strong>{formatCurrency(Math.abs(totals.bill - data.systemTotal))} a {totals.bill > data.systemTotal ? 'mais' : 'menos'}</strong>.{' '}
              Para acertar, importe o arquivo em <Link href="/import" className="font-semibold underline">Importar extrato</Link> (o que já existe não duplica e os centavos são corrigidos).
            </div>
          )}

          {totals.notFound.length > 0 && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 p-3 text-sm text-amber-800 dark:text-amber-300">
              {totals.notFound.length} empréstimo(s) ({formatCurrency(totals.notFoundTotal)}) não foram achados no arquivo com o mesmo valor. Eles continuam sendo descontados.{' '}
              <button type="button" className="font-semibold underline" onClick={() => setTab('loans')}>Conferir</button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl bg-black/[0.045] dark:bg-white/[0.05] p-1 text-sm" role="tablist">
              {([
                ['summary', 'Resumo'],
                ['loans', `Empréstimos (${loans.length})`],
                ['lines', `Lançamentos (${lines.length})`],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={tab === value}
                  onClick={() => setTab(value)}
                  className={`px-3 py-1.5 rounded-lg font-medium ${tab === value ? 'bg-white text-ink shadow-soft dark:bg-white/[0.1] dark:text-white' : 'text-stone-500 dark:text-stone-400'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="flex-1" />
            <Button size="sm" variant="secondary" onClick={exportExcel} loading={exporting}>Baixar Excel</Button>
          </div>

          {tab === 'summary' && (
            <div className="grid lg:grid-cols-2 gap-4 items-start">
              <Card title="A conta" padding={false}>
                <table className="table-clean">
                  <tbody>
                    <Row label="Compras na fatura" value={totals.purchases} />
                    {totals.refunds > 0 && <Row label="(−) Estornos e créditos" value={-totals.refunds} />}
                    <Row label="Total da fatura" value={totals.bill} bold />
                    {totals.people.map(person => (
                      <Row key={person.name} label={`(−) ${person.name}`} value={-person.total} hint={person.marked > 0 && person.registered > 0 ? `${formatCurrency(person.registered)} registrado + ${formatCurrency(person.marked)} marcado` : person.marked > 0 ? 'marcado por você' : `${person.count} item(ns)`} />
                    ))}
                    <Row label="= Seu gasto" value={totals.mine} bold accent />
                  </tbody>
                </table>
                {paymentsIgnored > 0 && (
                  <p className="px-5 py-3 text-xs text-stone-500 dark:text-stone-400 border-t border-stone-100 dark:border-neutral-800">
                    {paymentsIgnored} pagamento(s) de fatura no arquivo foram ignorados.
                  </p>
                )}
              </Card>

              <Card title="Com o que você gastou" subtitle="Só as linhas que ficaram como suas" padding={false}>
                {totals.categories.length === 0 ? (
                  <p className="px-5 pb-5 text-sm text-stone-500">Nenhuma linha ficou como sua.</p>
                ) : (
                  <ul className="px-5 pb-5 space-y-2.5">
                    {totals.categories.map(item => (
                      <li key={item.category}>
                        <div className="flex items-baseline justify-between gap-2 text-sm">
                          <span className="text-stone-700 dark:text-stone-200">{item.category} <span className="text-xs text-stone-400">· {item.count}</span></span>
                          <span className="font-medium tabular-nums text-stone-900 dark:text-stone-100">{formatCurrency(item.amount)}</span>
                        </div>
                        <div className="mt-1 h-1.5 rounded-full bg-stone-100 dark:bg-neutral-800 overflow-hidden">
                          <div className="h-full rounded-full bg-primary-600 dark:bg-primary-400" style={{ width: `${maxCategory > 0 ? (item.amount / maxCategory) * 100 : 0}%` }} />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {Math.abs(totals.myLinesTotal - totals.refunds - totals.mine) > 0.009 && (
                  <p className="px-5 py-3 text-xs text-stone-500 dark:text-stone-400 border-t border-stone-100 dark:border-neutral-800">
                    As linhas suas somam {formatCurrency(totals.myLinesTotal)}. A diferença para o seu gasto vem dos empréstimos que não foram achados no arquivo.
                  </p>
                )}
              </Card>
            </div>
          )}

          {tab === 'loans' && (
            <Card padding={false} title="Empréstimos desta fatura" subtitle="Ligados automaticamente pelo valor, data e parcela. Troque se estiver errado.">
              {loans.length === 0 ? (
                <p className="px-5 pb-5 text-sm text-stone-500 dark:text-stone-400">
                  Nenhum empréstimo registrado na fatura de {formatMonthDisplay(parseStatementMonth(statementMonth))} do {data.cardName}. Se alguma compra é de outra pessoa, marque na aba Lançamentos.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="table-clean">
                    <thead>
                      <tr>
                        <th>Pessoa</th>
                        <th>Empréstimo</th>
                        <th className="!text-right">Valor</th>
                        <th>Linha da fatura</th>
                      </tr>
                    </thead>
                    <tbody>
                      {loans.map(item => {
                        const options = lines.filter(line => Math.abs(line.amount - item.amount) <= 0.05 || links[item.id] === line.id)
                        return (
                          <tr key={item.id}>
                            <td className="font-medium text-stone-800 dark:text-stone-100 whitespace-nowrap">{item.personName}</td>
                            <td className="min-w-[10rem]">
                              <p className="text-stone-700 dark:text-stone-200">{item.description}</p>
                              <p className="text-xs text-stone-400">
                                {shortDate(item.purchaseDate)}{item.installments > 1 && ` · parcela ${item.installmentNumber}/${item.installments}`}
                              </p>
                            </td>
                            <td className="text-right tabular-nums font-medium whitespace-nowrap">{formatCurrency(item.amount)}</td>
                            <td className="min-w-[16rem]">
                              <div className="flex items-center gap-2">
                                <span className={`h-2 w-2 shrink-0 rounded-full ${links[item.id] ? 'bg-emerald-500' : 'bg-amber-500'}`} aria-hidden="true" />
                                <select
                                  aria-label={`Linha da fatura para ${item.description}`}
                                  className="field !py-1.5 !text-xs"
                                  value={links[item.id] || ''}
                                  onChange={(e) => linkLoan(item.id, e.target.value)}
                                >
                                  <option value="">Não achei na fatura</option>
                                  {options.map(line => (
                                    <option key={line.id} value={line.id}>
                                      {shortDate(line.date)} · {line.description}{line.installment ? ` ${line.installment.current}/${line.installment.total}` : ''} · {formatCurrency(line.amount)}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="font-semibold">
                        <td colSpan={2}>Total</td>
                        <td className="text-right tabular-nums">{formatCurrency(totals.loansTotal)}</td>
                        <td className="text-xs font-normal text-stone-500">{loans.length - totals.notFound.length} de {loans.length} achados</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </Card>
          )}

          {tab === 'lines' && (
            <Card padding={false} title="Linhas da fatura" subtitle="Em “De quem”, marque as compras que são de outra pessoa.">
              <div className="px-5 pb-3 flex flex-wrap gap-2 text-sm">
                {([['all', 'Todas'], ['mine', 'Minhas'], ['others', 'De outras pessoas']] as const).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setLineFilter(value)}
                    className={`chip !px-3 !py-1 ${lineFilter === value ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900' : 'bg-stone-100 text-stone-600 dark:bg-neutral-800 dark:text-stone-300'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="overflow-x-auto max-h-[65vh] overflow-y-auto border-t border-stone-100 dark:border-neutral-800">
                <table className="table-clean">
                  <thead className="sticky top-0 bg-white dark:bg-neutral-900 z-10">
                    <tr>
                      <th>Data</th>
                      <th>Descrição</th>
                      <th>Categoria</th>
                      <th className="!text-right">Valor</th>
                      <th>De quem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleLines.map(line => {
                      const linked = loanByLine.get(line.id)
                      return (
                        <tr key={line.id} className={ownerOf(line) !== MINE ? 'bg-amber-50/50 dark:bg-amber-950/10' : ''}>
                          <td className="whitespace-nowrap tabular-nums text-stone-500 dark:text-stone-400">{shortDate(line.date)}</td>
                          <td className="min-w-[12rem]">
                            <span className="text-stone-800 dark:text-stone-100">{line.description}</span>
                            {line.installment && <span className="ml-1.5 chip bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300">{line.installment.current}/{line.installment.total}</span>}
                          </td>
                          <td className="whitespace-nowrap text-stone-500 dark:text-stone-400">{ownerOf(line) === MINE ? line.category : 'Empréstimos'}</td>
                          <td className="text-right tabular-nums font-medium whitespace-nowrap">{formatCurrency(line.amount)}</td>
                          <td className="min-w-[10rem]">
                            {linked ? (
                              <span className="chip bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300" title={`Ligado ao empréstimo: ${linked.description}`}>
                                {linked.personName} · empréstimo
                              </span>
                            ) : (
                              <select
                                aria-label={`De quem é ${line.description}`}
                                className="field !py-1.5 !text-xs"
                                value={manual[line.id] || MINE}
                                onChange={(e) => {
                                  const value = e.target.value
                                  if (value === '__new__') {
                                    const name = window.prompt('Nome da pessoa')?.trim()
                                    if (name) setManual(current => ({ ...current, [line.id]: name }))
                                    return
                                  }
                                  setManual(current => {
                                    const next = { ...current }
                                    if (value) next[line.id] = value
                                    else delete next[line.id]
                                    return next
                                  })
                                }}
                              >
                                <option value={MINE}>Meu</option>
                                {Array.from(new Set([...data.people, ...Object.values(manual)])).map(name => (
                                  <option key={name} value={name}>{name}</option>
                                ))}
                                <option value="__new__">Outra pessoa…</option>
                              </select>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              {credits.length > 0 && (
                <div className="px-5 py-3 border-t border-stone-100 dark:border-neutral-800 text-xs text-stone-500 dark:text-stone-400">
                  Estornos e créditos (já descontados do total): {credits.map(credit => `${credit.description} ${formatCurrency(credit.amount)}`).join(' · ')}
                </div>
              )}
            </Card>
          )}
        </>
      )}
    </div>
  )
}

function Stat({ label, value, hint, tone = 'text-stone-900 dark:text-stone-50', strong = false }: { label: string; value: number; hint?: string; tone?: string; strong?: boolean }) {
  return (
    <div className={`rounded-2xl border p-4 shadow-soft ${strong ? 'bg-primary-50/70 dark:bg-primary-950/30 border-primary-200 dark:border-primary-900/60' : 'bg-white dark:bg-neutral-900 border-stone-200/70 dark:border-neutral-800'}`}>
      <p className="eyebrow">{label}</p>
      <p className={`mt-1 text-xl sm:text-2xl figure ${tone}`}>{value < 0 ? `− ${formatCurrency(-value)}` : formatCurrency(value)}</p>
      {hint && <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">{hint}</p>}
    </div>
  )
}

function Row({ label, value, hint, bold = false, accent = false }: { label: string; value: number; hint?: string; bold?: boolean; accent?: boolean }) {
  return (
    <tr className={bold ? 'font-semibold' : ''}>
      <td className={accent ? 'text-primary-700 dark:text-primary-300' : 'text-stone-700 dark:text-stone-200'}>
        {label}
        {hint && <span className="block text-xs font-normal text-stone-400">{hint}</span>}
      </td>
      <td className={`text-right tabular-nums whitespace-nowrap ${accent ? 'text-primary-700 dark:text-primary-300' : value < 0 ? 'text-amber-600 dark:text-amber-400' : 'text-stone-900 dark:text-stone-100'}`}>
        {value < 0 ? `− ${formatCurrency(-value)}` : formatCurrency(value)}
      </td>
    </tr>
  )
}
