'use client'

import { Fragment, useMemo, useState } from 'react'
import Link from 'next/link'
import Card, { EmptyState } from '@/components/ui/Card'
import Button from '@/components/ui/Button'
import { LedgerResult, LedgerRow } from '@/lib/actions/ledger'
import { updatePurchaseDetails } from '@/lib/actions/purchases'
import { updateDebitTransaction } from '@/lib/actions/debit'
import { updateIncomeTransaction } from '@/lib/actions/income'
import { INCOME_CATEGORIES, SPENDING_CATEGORIES } from '@/lib/categories'
import { formatCurrency, formatMonthDisplay, parseStatementMonth } from '@/lib/utils'

type SortKey = 'date' | 'competence' | 'account' | 'description' | 'category' | 'inflow' | 'outflow'
type GroupKey = 'none' | 'competence' | 'category' | 'account'
type View = 'entries' | 'pivot'

const MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const PERIODS = [1, 3, 6, 12]
const PAGE = 300

function monthShort(month: string) {
  const [year, value] = month.split('-').map(Number)
  return `${MONTHS_SHORT[value - 1]}/${String(year).slice(2)}`
}

function dateBr(key: string) {
  const [y, m, d] = key.split('-')
  return `${d}/${m}/${y}`
}

const round = (value: number) => Math.round(value * 100) / 100

const KIND_LABEL: Record<LedgerRow['kind'], string> = { card: 'Cartão', debit: 'Débito', income: 'Receita' }

export default function LedgerView({ ledger, month, period, includeLoans }: {
  ledger: LedgerResult
  month: string
  period: number
  includeLoans: boolean
}) {
  const [rows, setRows] = useState(ledger.rows)
  const [view, setView] = useState<View>('entries')
  const [search, setSearch] = useState('')
  const [flow, setFlow] = useState<'all' | 'out' | 'in'>('all')
  const [account, setAccount] = useState('')
  const [category, setCategory] = useState('')
  const [group, setGroup] = useState<GroupKey>('none')
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'date', dir: 1 })
  const [limit, setLimit] = useState(PAGE)
  const [savingKey, setSavingKey] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)

  const href = (patch: Record<string, string | null>) => {
    const params = new URLSearchParams({ month, period: String(period), ...(includeLoans ? { loans: '1' } : {}) })
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) params.delete(key)
      else params.set(key, value)
    }
    return `/ledger?${params.toString()}`
  }

  const base = useMemo(() => (includeLoans ? rows : rows.filter(row => !row.person)), [rows, includeLoans])
  const accounts = useMemo(() => Array.from(new Set(base.map(row => row.account))).sort(), [base])
  const categories = useMemo(() => Array.from(new Set(base.map(row => row.category))).sort((a, b) => a.localeCompare(b, 'pt-BR')), [base])

  const filtered = useMemo(() => {
    const text = search.trim().toLowerCase()
    return base.filter(row =>
      (flow === 'all' || (flow === 'out' ? row.outflow > 0 : row.inflow > 0)) &&
      (!account || row.account === account) &&
      (!category || row.category === category) &&
      (!text || `${row.description} ${row.person ?? ''} ${row.category} ${row.account}`.toLowerCase().includes(text))
    )
  }, [base, flow, account, category, search])

  const sorted = useMemo(() => {
    const list = [...filtered]
    const { key, dir } = sort
    list.sort((a, b) => {
      const av = a[key]
      const bv = b[key]
      const cmp = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv), 'pt-BR')
      return cmp * dir || a.date.localeCompare(b.date)
    })
    return list
  }, [filtered, sort])

  const totals = useMemo(() => {
    const inflow = round(filtered.reduce((sum, row) => sum + row.inflow, 0))
    const outflow = round(filtered.reduce((sum, row) => sum + row.outflow, 0))
    return { inflow, outflow, result: round(inflow - outflow), count: filtered.length }
  }, [filtered])

  // Saldo acumulado só faz sentido em ordem de data, sem agrupar.
  const showBalance = group === 'none' && sort.key === 'date' && sort.dir === 1
  const balances = useMemo(() => {
    const map = new Map<string, number>()
    let running = 0
    for (const row of sorted) {
      running = round(running + row.inflow - row.outflow)
      map.set(row.key, running)
    }
    return map
  }, [sorted])

  const groups = useMemo(() => {
    if (group === 'none') return [{ label: '', rows: sorted.slice(0, limit) }]
    const map = new Map<string, LedgerRow[]>()
    for (const row of sorted) {
      const label = group === 'competence' ? row.competence : group === 'category' ? row.category : row.account
      map.set(label, [...(map.get(label) || []), row])
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b, 'pt-BR'))
      .map(([label, list]) => ({ label: group === 'competence' ? formatMonthDisplay(parseStatementMonth(label)) : label, rows: list }))
  }, [sorted, group, limit])

  // Tabela categoria × mês (estilo DRE): receitas, despesas e resultado.
  const pivot = useMemo(() => {
    const build = (list: LedgerRow[], field: 'inflow' | 'outflow') => {
      const map = new Map<string, Record<string, number>>()
      for (const row of list) {
        const value = row[field]
        if (!value) continue
        const entry = map.get(row.category) || {}
        entry[row.competence] = round((entry[row.competence] || 0) + value)
        map.set(row.category, entry)
      }
      return Array.from(map.entries())
        .map(([name, byMonth]) => ({ name, byMonth, total: round(Object.values(byMonth).reduce((a, b) => a + b, 0)) }))
        .sort((a, b) => b.total - a.total)
    }
    const income = build(filtered, 'inflow')
    const expense = build(filtered, 'outflow')
    const monthTotal = (list: typeof income, m: string) => round(list.reduce((sum, item) => sum + (item.byMonth[m] || 0), 0))
    return { income, expense, monthTotal }
  }, [filtered])

  const toggleSort = (key: SortKey) => setSort(current => ({ key, dir: current.key === key ? (current.dir === 1 ? -1 : 1) : key === 'inflow' || key === 'outflow' ? -1 : 1 }))

  const changeCategory = async (row: LedgerRow, next: string) => {
    setSavingKey(row.key)
    setError(null)
    try {
      if (row.kind === 'card') await updatePurchaseDetails(row.refId, { description: row.rawDescription, category: next })
      else {
        const payload = { description: row.rawDescription, amount: String(row.kind === 'income' ? row.inflow : row.outflow), date: row.date, category: next }
        if (row.kind === 'debit') await updateDebitTransaction(row.refId, payload)
        else await updateIncomeTransaction(row.refId, payload)
      }
      // Compra parcelada: todas as parcelas mudam juntas.
      setRows(current => current.map(item => (item.kind === row.kind && item.refId === row.refId ? { ...item, category: next } : item)))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível mudar a categoria')
    } finally {
      setSavingKey(null)
    }
  }

  // Corrige o nome direto na planilha (compra parcelada: todas as parcelas mudam juntas).
  const renameRow = async (row: LedgerRow, next: string) => {
    const text = next.trim()
    if (!text || text === row.description) return
    setSavingKey(row.key)
    setError(null)
    try {
      let raw = text
      if (row.kind === 'card') {
        await updatePurchaseDetails(row.refId, { description: text, category: row.category, ...(row.person ? { personName: row.person } : {}) })
        if (row.person) raw = `[Empréstimo] ${row.person}: ${text}`
      } else {
        const payload = { description: text, amount: String(row.kind === 'income' ? row.inflow : row.outflow), date: row.date, category: row.category }
        if (row.kind === 'debit') await updateDebitTransaction(row.refId, payload)
        else await updateIncomeTransaction(row.refId, payload)
      }
      setRows(current => current.map(item => (item.kind === row.kind && item.refId === row.refId ? { ...item, description: text, rawDescription: raw } : item)))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível renomear')
    } finally {
      setSavingKey(null)
    }
  }

  const exportExcel = async () => {
    setExporting(true)
    try {
      const XLSX = await import('xlsx')
      const workbook = XLSX.utils.book_new()
      const money = '#,##0.00;[Red]-#,##0.00'
      const periodLabel = ledger.months.length > 1 ? `${monthShort(ledger.from)} a ${monthShort(ledger.to)}` : monthShort(ledger.to)
      const setMoney = (sheet: import('xlsx').WorkSheet, cols: number[], fromRow: number, toRow: number) => {
        for (let r = fromRow; r <= toRow; r++) {
          for (const c of cols) {
            const cell = sheet[XLSX.utils.encode_cell({ r, c })]
            if (cell && typeof cell.v === 'number') cell.z = money
          }
        }
      }

      // Resumo
      const summary = XLSX.utils.aoa_to_sheet([
        ['Planilha de lançamentos', periodLabel],
        ['Gerado em', new Date().toLocaleString('pt-BR')],
        ['Compras de terceiros no cartão', includeLoans ? 'Incluídas' : 'Fora'],
        [],
        ['Entradas', totals.inflow],
        ['Saídas', totals.outflow],
        ['Resultado', totals.result],
        ['Lançamentos', totals.count],
      ])
      setMoney(summary, [1], 4, 6)
      summary['!cols'] = [{ wch: 32 }, { wch: 22 }]
      XLSX.utils.book_append_sheet(workbook, summary, 'Resumo')

      // Lançamentos, um por linha, com filtro no cabeçalho
      const header = ['Data', 'Competência', 'Tipo', 'Conta', 'Descrição', 'Pessoa', 'Categoria', 'Parcela', 'Entrada', 'Saída', 'Saldo']
      let running = 0
      const body = [...filtered].sort((a, b) => a.date.localeCompare(b.date)).map(row => {
        running = round(running + row.inflow - row.outflow)
        return [dateBr(row.date), monthShort(row.competence), KIND_LABEL[row.kind], row.account, row.description, row.person ?? '', row.category, row.installment, row.inflow || null, row.outflow || null, running]
      })
      const entries = XLSX.utils.aoa_to_sheet([header, ...body, [], ['', '', '', '', 'TOTAL', '', '', '', totals.inflow, totals.outflow, totals.result]])
      setMoney(entries, [8, 9, 10], 1, body.length + 2)
      entries['!cols'] = [{ wch: 11 }, { wch: 11 }, { wch: 9 }, { wch: 18 }, { wch: 42 }, { wch: 16 }, { wch: 22 }, { wch: 8 }, { wch: 13 }, { wch: 13 }, { wch: 13 }]
      entries['!autofilter'] = { ref: `A1:K${body.length + 1}` }
      XLSX.utils.book_append_sheet(workbook, entries, 'Lançamentos')

      // DRE mensal
      const months = ledger.months
      const dre: (string | number | null)[][] = [['Categoria', ...months.map(monthShort), 'Total', '% do grupo']]
      const section = (title: string, list: typeof pivot.income) => {
        const total = round(list.reduce((sum, item) => sum + item.total, 0))
        dre.push([title.toUpperCase()])
        for (const item of list) dre.push([item.name, ...months.map(m => item.byMonth[m] || 0), item.total, total ? round((item.total / total) * 100) : 0])
        dre.push([`Total ${title.toLowerCase()}`, ...months.map(m => pivot.monthTotal(list, m)), total, 100])
        dre.push([])
        return total
      }
      const totalIn = section('Receitas', pivot.income)
      const totalOut = section('Despesas', pivot.expense)
      dre.push(['RESULTADO', ...months.map(m => round(pivot.monthTotal(pivot.income, m) - pivot.monthTotal(pivot.expense, m))), round(totalIn - totalOut)])
      const dreSheet = XLSX.utils.aoa_to_sheet(dre)
      setMoney(dreSheet, months.map((_, i) => i + 1).concat(months.length + 1), 1, dre.length)
      dreSheet['!cols'] = [{ wch: 26 }, ...months.map(() => ({ wch: 12 })), { wch: 14 }, { wch: 11 }]
      XLSX.utils.book_append_sheet(workbook, dreSheet, 'Por categoria x mês')

      // Por conta
      const byAccount = new Map<string, { inflow: number; outflow: number; count: number }>()
      for (const row of filtered) {
        const entry = byAccount.get(row.account) || { inflow: 0, outflow: 0, count: 0 }
        entry.inflow += row.inflow
        entry.outflow += row.outflow
        entry.count++
        byAccount.set(row.account, entry)
      }
      const accountRows = Array.from(byAccount.entries()).map(([name, entry]) => [name, round(entry.inflow), round(entry.outflow), round(entry.inflow - entry.outflow), entry.count])
      const accountSheet = XLSX.utils.aoa_to_sheet([['Conta', 'Entradas', 'Saídas', 'Resultado', 'Lançamentos'], ...accountRows])
      setMoney(accountSheet, [1, 2, 3], 1, accountRows.length)
      accountSheet['!cols'] = [{ wch: 22 }, { wch: 13 }, { wch: 13 }, { wch: 13 }, { wch: 12 }]
      XLSX.utils.book_append_sheet(workbook, accountSheet, 'Por conta')

      XLSX.writeFile(workbook, `planilha-${ledger.from}${ledger.from !== ledger.to ? `-a-${ledger.to}` : ''}.xlsx`)
    } finally {
      setExporting(false)
    }
  }

  const SortHeader = ({ label, field, right = false }: { label: string; field: SortKey; right?: boolean }) => (
    <th className={right ? '!text-right' : ''} aria-sort={sort.key === field ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => toggleSort(field)} className={`inline-flex items-center gap-1 font-semibold hover:text-stone-900 dark:hover:text-stone-100 ${right ? 'flex-row-reverse' : ''}`}>
        {label}
        <span className={`text-[10px] ${sort.key === field ? 'opacity-100' : 'opacity-0'}`}>{sort.dir === 1 ? '▲' : '▼'}</span>
      </button>
    </th>
  )

  const shownCount = group === 'none' ? Math.min(limit, sorted.length) : sorted.length

  return (
    <div className="space-y-4">
      {/* Período */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-xl bg-black/[0.045] dark:bg-white/[0.05] p-1 text-sm">
          {PERIODS.map(value => (
            <Link key={value} href={href({ period: String(value) })} className={`px-3 py-1.5 rounded-lg font-medium ${period === value ? 'bg-white text-ink shadow-soft dark:bg-white/[0.1] dark:text-white' : 'text-stone-500 dark:text-stone-400'}`}>
              {value === 1 ? '1 mês' : `${value} meses`}
            </Link>
          ))}
        </div>
        <Link href={href({ loans: includeLoans ? null : '1' })} className={`chip !px-3 !py-1.5 ${includeLoans ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900' : 'bg-stone-100 text-stone-600 dark:bg-neutral-800 dark:text-stone-300'}`}>
          {includeLoans ? '✓ ' : ''}Mostrar compras de terceiros
        </Link>
        <span className="flex-1" />
        <Button size="sm" variant="secondary" onClick={exportExcel} loading={exporting} disabled={filtered.length === 0}>Baixar Excel</Button>
      </div>

      {/* Totais */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Total label="Entradas" value={totals.inflow} tone="text-emerald-600 dark:text-emerald-400" />
        <Total label="Saídas" value={totals.outflow} tone="text-rose-600 dark:text-rose-400" />
        <Total label="Resultado" value={totals.result} tone={totals.result >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'} />
        <div className="rounded-2xl bg-white dark:bg-neutral-900 border border-black/[0.07] dark:border-white/[0.07] p-4 shadow-soft">
          <p className="eyebrow">Lançamentos</p>
          <p className="mt-1 text-xl sm:text-2xl figure text-stone-900 dark:text-stone-50">{totals.count}</p>
          <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">{ledger.months.length > 1 ? `${monthShort(ledger.from)} a ${monthShort(ledger.to)}` : formatMonthDisplay(parseStatementMonth(ledger.to))}</p>
        </div>
      </div>

      {/* Filtros */}
      <Card padding={false}>
        <div className="p-4 flex flex-wrap items-end gap-3">
          <div className="inline-flex rounded-xl bg-black/[0.045] dark:bg-white/[0.05] p-1 text-sm" role="tablist">
            {([['entries', 'Lançamentos'], ['pivot', 'Categoria × mês']] as const).map(([value, label]) => (
              <button key={value} type="button" role="tab" aria-selected={view === value} onClick={() => setView(value)} className={`px-3 py-1.5 rounded-lg font-medium ${view === value ? 'bg-white text-ink shadow-soft dark:bg-white/[0.1] dark:text-white' : 'text-stone-500 dark:text-stone-400'}`}>
                {label}
              </button>
            ))}
          </div>
          <input type="search" placeholder="Buscar descrição, pessoa…" value={search} onChange={(e) => { setSearch(e.target.value); setLimit(PAGE) }} className="field !w-56 !py-2" aria-label="Buscar" />
          <select className="field !w-auto !py-2" value={flow} onChange={(e) => setFlow(e.target.value as typeof flow)} aria-label="Tipo">
            <option value="all">Entradas e saídas</option>
            <option value="out">Só saídas</option>
            <option value="in">Só entradas</option>
          </select>
          <select className="field !w-auto !py-2" value={account} onChange={(e) => setAccount(e.target.value)} aria-label="Conta">
            <option value="">Todas as contas</option>
            {accounts.map(item => <option key={item} value={item}>{item}</option>)}
          </select>
          <select className="field !w-auto !py-2" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Categoria">
            <option value="">Todas as categorias</option>
            {categories.map(item => <option key={item} value={item}>{item}</option>)}
          </select>
          {view === 'entries' && (
            <select className="field !w-auto !py-2" value={group} onChange={(e) => setGroup(e.target.value as GroupKey)} aria-label="Agrupar">
              <option value="none">Sem agrupar</option>
              <option value="competence">Agrupar por mês</option>
              <option value="category">Agrupar por categoria</option>
              <option value="account">Agrupar por conta</option>
            </select>
          )}
          {(search || flow !== 'all' || account || category || group !== 'none') && (
            <button type="button" className="text-sm font-medium text-primary-600 dark:text-primary-400 py-2" onClick={() => { setSearch(''); setFlow('all'); setAccount(''); setCategory(''); setGroup('none') }}>
              Limpar filtros
            </button>
          )}
        </div>
        {error && <p className="px-4 pb-3 text-sm text-rose-600 dark:text-rose-400">{error}</p>}
        {ledger.truncated && <p className="px-4 pb-3 text-xs text-amber-700 dark:text-amber-400">Período muito grande: mostrando só parte dos lançamentos. Escolha um período menor.</p>}

        {filtered.length === 0 ? (
          <div className="px-4 pb-6"><EmptyState title="Nada encontrado" text="Nenhum lançamento com esses filtros." /></div>
        ) : view === 'entries' ? (
          <>
            <div className="overflow-auto max-h-[70vh] border-t border-stone-100 dark:border-neutral-800">
              <table className="table-clean ledger-table">
                <thead className="sticky top-0 z-10 bg-stone-50 dark:bg-neutral-900">
                  <tr>
                    <SortHeader label="Data" field="date" />
                    <SortHeader label="Compet." field="competence" />
                    <SortHeader label="Conta" field="account" />
                    <SortHeader label="Descrição" field="description" />
                    <SortHeader label="Categoria" field="category" />
                    <th>Parc.</th>
                    <SortHeader label="Entrada" field="inflow" right />
                    <SortHeader label="Saída" field="outflow" right />
                    {showBalance && <th className="!text-right">Saldo</th>}
                  </tr>
                </thead>
                <tbody>
                  {groups.map(item => {
                    const inflow = round(item.rows.reduce((sum, row) => sum + row.inflow, 0))
                    const outflow = round(item.rows.reduce((sum, row) => sum + row.outflow, 0))
                    return (
                      <Fragment key={item.label || 'all'}>
                        {item.label && (
                          <tr className="bg-stone-100/80 dark:bg-neutral-800/70 font-semibold">
                            <td colSpan={6} className="text-stone-800 dark:text-stone-100">{item.label} <span className="font-normal text-xs text-stone-500">· {item.rows.length}</span></td>
                            <td className="text-right tabular-nums text-emerald-700 dark:text-emerald-400">{inflow ? formatCurrency(inflow) : ''}</td>
                            <td className="text-right tabular-nums text-rose-700 dark:text-rose-400">{outflow ? formatCurrency(outflow) : ''}</td>
                          </tr>
                        )}
                        {item.rows.map(row => {
                          const options: readonly string[] = row.kind === 'income' ? INCOME_CATEGORIES : SPENDING_CATEGORIES
                          return (
                            <tr key={row.key}>
                              <td className="whitespace-nowrap tabular-nums text-stone-500 dark:text-stone-400">{dateBr(row.date)}</td>
                              <td className="whitespace-nowrap tabular-nums text-stone-500 dark:text-stone-400">{monthShort(row.competence)}</td>
                              <td className="whitespace-nowrap text-stone-600 dark:text-stone-300">{row.account}</td>
                              <td className="min-w-[14rem] text-stone-800 dark:text-stone-100">
                                <EditableText value={row.description} disabled={savingKey === row.key} onSave={(next) => renameRow(row, next)} />
                                {row.person && <span className="ml-1.5 chip bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">{row.person}</span>}
                              </td>
                              <td className="min-w-[10rem]">
                                {row.person ? (
                                  <span className="text-stone-500 dark:text-stone-400">{row.category}</span>
                                ) : (
                                  <select
                                    aria-label={`Categoria de ${row.description}`}
                                    className="ledger-select"
                                    value={row.category}
                                    disabled={savingKey === row.key}
                                    onChange={(e) => changeCategory(row, e.target.value)}
                                  >
                                    {!options.includes(row.category) && <option value={row.category}>{row.category}</option>}
                                    {options.map(option => <option key={option} value={option}>{option}</option>)}
                                  </select>
                                )}
                              </td>
                              <td className="whitespace-nowrap tabular-nums text-stone-500 dark:text-stone-400">{row.installment}</td>
                              <td className="text-right whitespace-nowrap tabular-nums text-emerald-700 dark:text-emerald-400">{row.inflow ? formatCurrency(row.inflow) : ''}</td>
                              <td className="text-right whitespace-nowrap tabular-nums text-stone-900 dark:text-stone-100">{row.outflow ? formatCurrency(row.outflow) : ''}</td>
                              {showBalance && (
                                <td className={`text-right whitespace-nowrap tabular-nums ${(balances.get(row.key) ?? 0) < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-stone-500 dark:text-stone-400'}`}>
                                  {formatCurrency(balances.get(row.key) ?? 0)}
                                </td>
                              )}
                            </tr>
                          )
                        })}
                      </Fragment>
                    )
                  })}
                </tbody>
                <tfoot className="sticky bottom-0 bg-stone-50 dark:bg-neutral-900">
                  <tr className="font-semibold">
                    <td colSpan={6}>Total ({totals.count})</td>
                    <td className="text-right tabular-nums text-emerald-700 dark:text-emerald-400">{formatCurrency(totals.inflow)}</td>
                    <td className="text-right tabular-nums text-rose-700 dark:text-rose-400">{formatCurrency(totals.outflow)}</td>
                    {showBalance && <td className="text-right tabular-nums">{formatCurrency(totals.result)}</td>}
                  </tr>
                </tfoot>
              </table>
            </div>
            {shownCount < sorted.length && (
              <div className="p-3 text-center border-t border-stone-100 dark:border-neutral-800">
                <Button size="sm" variant="ghost" onClick={() => setLimit(value => value + PAGE)}>
                  Mostrar mais ({sorted.length - shownCount} restantes)
                </Button>
              </div>
            )}
          </>
        ) : (
          <div className="overflow-auto max-h-[70vh] border-t border-stone-100 dark:border-neutral-800">
            <table className="table-clean ledger-table">
              <thead className="sticky top-0 z-10 bg-stone-50 dark:bg-neutral-900">
                <tr>
                  <th>Categoria</th>
                  {ledger.months.map(m => <th key={m} className="!text-right">{monthShort(m)}</th>)}
                  <th className="!text-right">Total</th>
                  <th className="!text-right">Média</th>
                </tr>
              </thead>
              <tbody>
                {([['Receitas', pivot.income, 'text-emerald-700 dark:text-emerald-400'], ['Despesas', pivot.expense, 'text-rose-700 dark:text-rose-400']] as const).map(([title, list, tone]) => (
                  <Fragment key={title}>
                    <tr className="bg-stone-100/80 dark:bg-neutral-800/70">
                      <td colSpan={ledger.months.length + 3} className={`font-semibold uppercase text-xs tracking-wide ${tone}`}>{title}</td>
                    </tr>
                    {list.map(item => (
                      <tr key={item.name}>
                        <td className="text-stone-700 dark:text-stone-200 whitespace-nowrap">{item.name}</td>
                        {ledger.months.map(m => <td key={m} className="text-right tabular-nums whitespace-nowrap">{item.byMonth[m] ? formatCurrency(item.byMonth[m]) : <span className="text-stone-300 dark:text-stone-600">—</span>}</td>)}
                        <td className="text-right tabular-nums font-semibold whitespace-nowrap">{formatCurrency(item.total)}</td>
                        <td className="text-right tabular-nums text-stone-500 whitespace-nowrap">{formatCurrency(item.total / ledger.months.length)}</td>
                      </tr>
                    ))}
                    <tr className="font-semibold border-t border-stone-200 dark:border-neutral-700">
                      <td>Total {title.toLowerCase()}</td>
                      {ledger.months.map(m => <td key={m} className={`text-right tabular-nums whitespace-nowrap ${tone}`}>{formatCurrency(pivot.monthTotal(list, m))}</td>)}
                      <td className={`text-right tabular-nums whitespace-nowrap ${tone}`}>{formatCurrency(list.reduce((sum, item) => sum + item.total, 0))}</td>
                      <td className="text-right tabular-nums whitespace-nowrap">{formatCurrency(list.reduce((sum, item) => sum + item.total, 0) / ledger.months.length)}</td>
                    </tr>
                  </Fragment>
                ))}
                <tr className="bg-primary-50/70 dark:bg-primary-950/30 font-semibold">
                  <td className="text-primary-800 dark:text-primary-200">Resultado</td>
                  {ledger.months.map(m => {
                    const value = round(pivot.monthTotal(pivot.income, m) - pivot.monthTotal(pivot.expense, m))
                    return <td key={m} className={`text-right tabular-nums whitespace-nowrap ${value < 0 ? 'text-rose-700 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>{formatCurrency(value)}</td>
                  })}
                  <td className={`text-right tabular-nums whitespace-nowrap ${totals.result < 0 ? 'text-rose-700 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>{formatCurrency(totals.result)}</td>
                  <td className="text-right tabular-nums whitespace-nowrap">{formatCurrency(totals.result / ledger.months.length)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-xs text-stone-500 dark:text-stone-400">
        Competência: no cartão é o mês da fatura; no débito e nas receitas é o mês da data. Mudar a categoria ou clicar no nome para corrigir já salva.
      </p>
    </div>
  )
}

function Total({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="rounded-2xl bg-white dark:bg-neutral-900 border border-black/[0.07] dark:border-white/[0.07] p-4 shadow-soft">
      <p className="eyebrow">{label}</p>
      <p className={`mt-1 text-xl sm:text-2xl figure ${tone}`}>{formatCurrency(value)}</p>
    </div>
  )
}

/** Texto que vira campo ao clicar: Enter ou sair do campo salva, Esc cancela. */
function EditableText({ value, onSave, disabled }: { value: string; onSave: (next: string) => void; disabled?: boolean }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)

  if (editing) {
    return (
      <input
        autoFocus
        value={draft}
        maxLength={200}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { setEditing(false); onSave(draft) }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur() }
          if (e.key === 'Escape') { setDraft(value); setEditing(false) }
        }}
        aria-label="Nome do lançamento"
        className="w-full rounded-md border border-primary-400 bg-white dark:bg-neutral-900 px-1.5 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-primary-400/30"
      />
    )
  }
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => { setDraft(value); setEditing(true) }}
      className="group inline-flex max-w-full items-center gap-1.5 rounded-md px-1 -mx-1 text-left hover:bg-black/[0.04] dark:hover:bg-white/[0.05] disabled:opacity-50"
      title="Clique para corrigir o nome"
    >
      <span>{value}</span>
      <svg className="h-3.5 w-3.5 shrink-0 text-stone-400 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
      </svg>
    </button>
  )
}
