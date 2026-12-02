'use client'

import { useState } from 'react'
import Link from 'next/link'
import Card, { EmptyState } from '@/components/ui/Card'
import Button from '@/components/ui/Button'
import { SpendingAnalysis } from '@/lib/actions/analytics'
import { formatCurrency, formatMonthDisplay, parseStatementMonth } from '@/lib/utils'

// Paleta validada (claro e escuro) para as duas séries: cartão e débito.
const SERIES = {
  card: { label: 'Cartão', className: 'bg-[#0d9488] dark:bg-[#0f9f92]' },
  debit: { label: 'Débito', className: 'bg-[#d97706]' },
}

const MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

function monthShort(month: string) {
  const [year, value] = month.split('-').map(Number)
  return `${MONTHS_SHORT[value - 1]}/${String(year).slice(2)}`
}

function percentChange(current: number, previous: number) {
  if (previous <= 0) return null
  return (current - previous) / previous
}

function ChangeBadge({ current, previous, label = 'vs. período anterior' }: { current: number; previous: number; label?: string }) {
  const change = percentChange(current, previous)
  if (change === null) return <span className="text-xs text-stone-400">sem base anterior</span>
  const up = change > 0
  return (
    <span className={`text-xs font-medium ${up ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`} title={label}>
      {up ? '▲' : '▼'} {Math.abs(change * 100).toFixed(0)}% <span className="font-normal text-stone-500 dark:text-stone-400">{label}</span>
    </span>
  )
}

export default function AnalyticsView({ analysis, month, period, includeLoans }: {
  analysis: SpendingAnalysis
  month: string
  period: number
  includeLoans: boolean
}) {
  const [hoverMonth, setHoverMonth] = useState<string | null>(null)
  const [showTable, setShowTable] = useState(false)
  const [exporting, setExporting] = useState(false)

  const href = (patch: Record<string, string | null>) => {
    const params = new URLSearchParams({ month, period: String(period), ...(includeLoans ? { loans: '1' } : {}) })
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) params.delete(key)
      else params.set(key, value)
    }
    return `/analytics?${params.toString()}`
  }

  const multiMonth = analysis.months.length > 1
  const maxCategory = analysis.categories[0]?.amount || 0
  const maxMonth = Math.max(...analysis.byMonth.map(item => item.total), 0)
  const leftover = analysis.income - analysis.total
  const topCategories = analysis.categories.slice(0, 8).map(item => item.category)
  const matrixMax = Math.max(0, ...analysis.byMonth.flatMap(item => topCategories.map(category => item.byCategory[category] || 0)))

  const exportExcel = async () => {
    setExporting(true)
    try {
      const XLSX = await import('xlsx')
      const workbook = XLSX.utils.book_new()
      const periodLabel = analysis.months.length > 1
        ? `${formatMonthDisplay(parseStatementMonth(analysis.from))} a ${formatMonthDisplay(parseStatementMonth(analysis.to))}`
        : formatMonthDisplay(parseStatementMonth(analysis.to))

      const summary = XLSX.utils.aoa_to_sheet([
        ['Resumo de gastos', periodLabel],
        [],
        ['Total gasto', analysis.total],
        ['Cartão', analysis.card],
        ['Débito', analysis.debit],
        ['Média por mês', analysis.averagePerMonth],
        ['Receitas no período', analysis.income],
        ['Sobra (receitas - gastos)', Number(leftover.toFixed(2))],
        ['Período anterior (mesmo tamanho)', analysis.previousTotal],
        ['Compras de terceiros no cartão', analysis.loansOnCards],
        ['Terceiros incluídos no total?', includeLoans ? 'Sim' : 'Não'],
      ])
      summary['!cols'] = [{ wch: 34 }, { wch: 22 }]
      XLSX.utils.book_append_sheet(workbook, summary, 'Resumo')

      const categories = XLSX.utils.json_to_sheet(analysis.categories.map(item => ({
        Categoria: item.category,
        Valor: item.amount,
        '% do total': Number((item.share * 100).toFixed(1)),
        Lançamentos: item.count,
        'Período anterior': item.previous,
        'Variação %': item.previous > 0 ? Number((((item.amount - item.previous) / item.previous) * 100).toFixed(1)) : '',
      })))
      categories['!cols'] = [{ wch: 26 }, { wch: 14 }, { wch: 12 }, { wch: 13 }, { wch: 16 }, { wch: 12 }]
      XLSX.utils.book_append_sheet(workbook, categories, 'Categorias')

      const allCategories = analysis.categories.map(item => item.category)
      const monthly = XLSX.utils.json_to_sheet(analysis.byMonth.map(item => {
        const row: Record<string, string | number> = {
          Mês: formatMonthDisplay(parseStatementMonth(item.month)),
          Receitas: item.income,
          Cartão: item.card,
          Débito: item.debit,
          'Total gasto': item.total,
          Sobra: Number((item.income - item.total).toFixed(2)),
        }
        for (const category of allCategories) row[category] = item.byCategory[category] || 0
        return row
      }))
      monthly['!cols'] = [{ wch: 18 }, ...Array(5 + allCategories.length).fill({ wch: 14 })]
      XLSX.utils.book_append_sheet(workbook, monthly, 'Mês a mês')

      const merchants = XLSX.utils.json_to_sheet(analysis.merchants.map(item => ({
        Estabelecimento: item.label,
        Categoria: item.category,
        Vezes: item.count,
        Total: item.amount,
        'Média por compra': Number((item.amount / item.count).toFixed(2)),
      })))
      merchants['!cols'] = [{ wch: 40 }, { wch: 22 }, { wch: 8 }, { wch: 14 }, { wch: 16 }]
      XLSX.utils.book_append_sheet(workbook, merchants, 'Onde mais gasta')

      const items = XLSX.utils.json_to_sheet(analysis.items.map(item => ({
        Data: item.date.split('-').reverse().join('/'),
        'Mês (fatura)': item.month,
        Descrição: item.description,
        Parcela: item.installment,
        Categoria: item.category,
        Origem: item.source,
        'Cartão/Conta': item.account,
        Valor: item.amount,
      })))
      items['!cols'] = [{ wch: 11 }, { wch: 12 }, { wch: 44 }, { wch: 8 }, { wch: 22 }, { wch: 9 }, { wch: 16 }, { wch: 12 }]
      items['!autofilter'] = { ref: `A1:H${analysis.items.length + 1}` }
      XLSX.utils.book_append_sheet(workbook, items, 'Lançamentos')

      XLSX.writeFile(workbook, `gastos-${analysis.from}${multiMonth ? `-a-${analysis.to}` : ''}.xlsx`)
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="space-y-5">
      {/* Filtros em uma linha */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-xl bg-white dark:bg-neutral-900 border border-stone-200 dark:border-neutral-800 p-1 text-sm">
          {[1, 3, 6, 12].map(option => (
            <Link
              key={option}
              href={href({ period: String(option) })}
              className={`px-3 py-1.5 rounded-lg font-medium ${period === option ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900' : 'text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-neutral-800'}`}
            >
              {option === 1 ? 'Só o mês' : `${option} meses`}
            </Link>
          ))}
        </div>
        <Link
          href={href({ loans: includeLoans ? null : '1' })}
          className="inline-flex items-center gap-2 rounded-xl bg-white dark:bg-neutral-900 border border-stone-200 dark:border-neutral-800 px-3 py-2 text-sm text-stone-600 dark:text-stone-300"
          role="switch"
          aria-checked={includeLoans}
        >
          <span className={`relative h-4 w-7 rounded-full ${includeLoans ? 'bg-primary-600' : 'bg-stone-300 dark:bg-neutral-700'}`}>
            <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white ${includeLoans ? 'left-3.5' : 'left-0.5'}`} />
          </span>
          Incluir compras de terceiros
        </Link>
        <span className="flex-1" />
        <Button variant="secondary" onClick={exportExcel} loading={exporting} disabled={analysis.items.length === 0}>
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M12 10v6m0 0l-3-3m3 3l3-3M6 20h12a2 2 0 002-2V8l-6-6H6a2 2 0 00-2 2v14a2 2 0 002 2z" /></svg>
          Planilha Excel
        </Button>
      </div>

      {analysis.items.length === 0 ? (
        <Card>
          <EmptyState
            title="Nenhum gasto nesse período"
            text="Lance compras e débitos, ou importe o extrato do banco para preencher as análises."
            action={<Link href="/import"><Button>Importar extrato</Button></Link>}
          />
        </Card>
      ) : (
        <>
          {/* Números principais */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card>
              <p className="text-xs font-medium text-stone-500 dark:text-stone-400">Total gasto</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-stone-900 dark:text-stone-50">{formatCurrency(analysis.total)}</p>
              <div className="mt-1"><ChangeBadge current={analysis.total} previous={analysis.previousTotal} /></div>
            </Card>
            <Card>
              <p className="text-xs font-medium text-stone-500 dark:text-stone-400">{multiMonth ? 'Média por mês' : 'Média por dia'}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-stone-900 dark:text-stone-50">
                {formatCurrency(multiMonth ? analysis.averagePerMonth : analysis.total / new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate())}
              </p>
              <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">{analysis.items.length} lançamentos</p>
            </Card>
            <Card>
              <p className="text-xs font-medium text-stone-500 dark:text-stone-400">Cartão · Débito</p>
              <p className="mt-1 text-lg font-semibold tabular-nums text-stone-900 dark:text-stone-50">{formatCurrency(analysis.card)}</p>
              <p className="text-sm tabular-nums text-stone-600 dark:text-stone-300">{formatCurrency(analysis.debit)} no débito</p>
            </Card>
            <Card>
              <p className="text-xs font-medium text-stone-500 dark:text-stone-400">Sobra (receitas − gastos)</p>
              <p className={`mt-1 text-2xl font-semibold tabular-nums ${leftover >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>{formatCurrency(leftover)}</p>
              <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">receitas {formatCurrency(analysis.income)}</p>
            </Card>
          </div>

          {!includeLoans && analysis.loansOnCards > 0 && (
            <p className="text-xs text-stone-500 dark:text-stone-400">
              {formatCurrency(analysis.loansOnCards)} em compras de terceiros no seu cartão ficaram fora dessas contas.{' '}
              <Link href={href({ loans: '1' })} className="text-primary-600 dark:text-primary-400 font-medium">Incluir</Link>
            </p>
          )}

          <div className="grid lg:grid-cols-5 gap-4 items-start">
            {/* Categorias */}
            <Card className="lg:col-span-3" title="Por categoria" subtitle="Onde vai o seu dinheiro">
              <ul className="space-y-3">
                {analysis.categories.map(item => (
                  <li key={item.category} className="group" title={`${item.category}: ${formatCurrency(item.amount)} · ${item.count} lançamento(s)`}>
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="font-medium text-stone-800 dark:text-stone-100 truncate">{item.category}</span>
                      <span className="shrink-0 tabular-nums text-stone-900 dark:text-stone-100 font-medium">
                        {formatCurrency(item.amount)}
                        <span className="ml-2 text-xs font-normal text-stone-500 dark:text-stone-400">{(item.share * 100).toFixed(0)}%</span>
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-3">
                      <div className="h-2 flex-1 rounded-full bg-stone-100 dark:bg-neutral-800 overflow-hidden">
                        <div className="h-full rounded-full bg-[#0d9488] dark:bg-[#0f9f92] group-hover:opacity-80" style={{ width: `${maxCategory > 0 ? (item.amount / maxCategory) * 100 : 0}%` }} />
                      </div>
                      <span className="w-28 shrink-0 text-right">
                        {item.previous > 0 ? <ChangeBadge current={item.amount} previous={item.previous} label="" /> : <span className="text-xs text-stone-400">novo</span>}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>

            {/* Onde mais gasta */}
            <Card className="lg:col-span-2" title="Onde mais gasta" subtitle="Estabelecimentos somados" padding={false}>
              <ol className="divide-y divide-stone-100 dark:divide-neutral-800">
                {analysis.merchants.slice(0, 12).map((item, index) => (
                  <li key={item.label + index} className="flex items-center gap-3 px-5 py-2.5">
                    <span className="w-5 text-xs tabular-nums text-stone-400">{index + 1}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-stone-800 dark:text-stone-100 truncate">{item.label}</p>
                      <p className="text-xs text-stone-500 dark:text-stone-400">{item.category} · {item.count}×</p>
                    </div>
                    <span className="text-sm font-medium tabular-nums text-stone-900 dark:text-stone-100">{formatCurrency(item.amount)}</span>
                  </li>
                ))}
              </ol>
            </Card>
          </div>

          {/* Mês a mês */}
          {multiMonth && (
            <Card
              title="Mês a mês"
              subtitle="Gastos no cartão e no débito"
              action={<button type="button" className="text-sm font-medium text-primary-600 dark:text-primary-400" onClick={() => setShowTable(value => !value)}>{showTable ? 'Ver gráfico' : 'Ver tabela'}</button>}
            >
              <div className="flex items-center gap-4 mb-4 text-xs text-stone-600 dark:text-stone-300">
                {Object.values(SERIES).map(serie => (
                  <span key={serie.label} className="inline-flex items-center gap-1.5"><span className={`h-2.5 w-2.5 rounded-sm ${serie.className}`} />{serie.label}</span>
                ))}
              </div>
              {showTable ? (
                <div className="overflow-x-auto">
                  <table className="table-clean">
                    <thead><tr><th>Mês</th><th className="!text-right">Cartão</th><th className="!text-right">Débito</th><th className="!text-right">Total</th><th className="!text-right">Receitas</th><th className="!text-right">Sobra</th></tr></thead>
                    <tbody>
                      {analysis.byMonth.map(item => (
                        <tr key={item.month}>
                          <td className="capitalize">{formatMonthDisplay(parseStatementMonth(item.month))}</td>
                          <td className="text-right tabular-nums">{formatCurrency(item.card)}</td>
                          <td className="text-right tabular-nums">{formatCurrency(item.debit)}</td>
                          <td className="text-right tabular-nums font-medium">{formatCurrency(item.total)}</td>
                          <td className="text-right tabular-nums">{formatCurrency(item.income)}</td>
                          <td className={`text-right tabular-nums ${item.income - item.total >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>{formatCurrency(item.income - item.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="relative">
                  <div className="flex items-end gap-2 sm:gap-3 h-56 border-b border-stone-200 dark:border-neutral-800">
                    {analysis.byMonth.map(item => {
                      const height = maxMonth > 0 ? (item.total / maxMonth) * 100 : 0
                      const active = hoverMonth === item.month
                      return (
                        <div
                          key={item.month}
                          className="relative flex-1 h-full flex flex-col justify-end items-center"
                          onMouseEnter={() => setHoverMonth(item.month)}
                          onMouseLeave={() => setHoverMonth(null)}
                          onFocus={() => setHoverMonth(item.month)}
                          onBlur={() => setHoverMonth(null)}
                          tabIndex={0}
                          aria-label={`${formatMonthDisplay(parseStatementMonth(item.month))}: cartão ${formatCurrency(item.card)}, débito ${formatCurrency(item.debit)}`}
                        >
                          {active && (
                            <div className="absolute bottom-full mb-2 z-10 w-44 rounded-xl bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 p-2.5 text-xs shadow-soft-lg pointer-events-none">
                              <p className="font-semibold capitalize mb-1">{formatMonthDisplay(parseStatementMonth(item.month))}</p>
                              <p className="flex justify-between"><span>Cartão</span><span className="tabular-nums">{formatCurrency(item.card)}</span></p>
                              <p className="flex justify-between"><span>Débito</span><span className="tabular-nums">{formatCurrency(item.debit)}</span></p>
                              <p className="flex justify-between font-semibold mt-1 pt-1 border-t border-white/20 dark:border-stone-900/20"><span>Total</span><span className="tabular-nums">{formatCurrency(item.total)}</span></p>
                            </div>
                          )}
                          <div className={`w-full max-w-[3rem] flex flex-col justify-end gap-[2px] ${active ? 'opacity-90' : ''}`} style={{ height: `${height}%` }}>
                            {item.debit > 0 && <div className={`${SERIES.debit.className} rounded-t-[4px]`} style={{ height: `${(item.debit / item.total) * 100}%` }} />}
                            {item.card > 0 && <div className={`${SERIES.card.className} ${item.debit > 0 ? '' : 'rounded-t-[4px]'}`} style={{ height: `${(item.card / item.total) * 100}%` }} />}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                  <div className="flex gap-2 sm:gap-3 mt-2">
                    {analysis.byMonth.map(item => (
                      <span key={item.month} className="flex-1 text-center text-[11px] capitalize text-stone-500 dark:text-stone-400">{monthShort(item.month)}</span>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          )}

          {/* Categoria x mês */}
          {multiMonth && topCategories.length > 0 && (
            <Card title="Categorias ao longo dos meses" subtitle="Quanto mais escuro, maior o gasto" padding={false}>
              <div className="overflow-x-auto">
                <table className="table-clean">
                  <thead>
                    <tr>
                      <th>Categoria</th>
                      {analysis.byMonth.map(item => <th key={item.month} className="!text-right capitalize">{monthShort(item.month)}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {topCategories.map(category => (
                      <tr key={category}>
                        <td className="font-medium whitespace-nowrap">{category}</td>
                        {analysis.byMonth.map(item => {
                          const value = item.byCategory[category] || 0
                          const intensity = matrixMax > 0 ? value / matrixMax : 0
                          return (
                            <td key={item.month} className="!p-1 text-right">
                              <span
                                className={`block rounded-md px-2 py-1.5 tabular-nums text-xs ${intensity > 0.55 ? 'text-white' : 'text-stone-700 dark:text-stone-200'}`}
                                style={{ backgroundColor: value > 0 ? `rgba(13, 148, 136, ${0.08 + intensity * 0.82})` : 'transparent' }}
                              >
                                {value > 0 ? formatCurrency(value) : '—'}
                              </span>
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {/* Maiores gastos */}
          <Card title="Maiores gastos do período" padding={false}>
            <div className="overflow-x-auto">
              <table className="table-clean">
                <thead><tr><th>Data</th><th>Descrição</th><th>Categoria</th><th>Origem</th><th className="!text-right">Valor</th></tr></thead>
                <tbody>
                  {analysis.biggest.map((item, index) => (
                    <tr key={index}>
                      <td className="whitespace-nowrap tabular-nums text-stone-500 dark:text-stone-400">{item.date.split('-').reverse().join('/')}</td>
                      <td className="min-w-[12rem]">{item.description}{item.installment && <span className="ml-1 text-xs text-stone-400">({item.installment})</span>}</td>
                      <td className="whitespace-nowrap">{item.category}</td>
                      <td className="whitespace-nowrap text-stone-500 dark:text-stone-400">{item.account}</td>
                      <td className="text-right tabular-nums font-medium">{formatCurrency(item.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  )
}
