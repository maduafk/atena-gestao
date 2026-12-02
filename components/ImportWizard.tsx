'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import Card from '@/components/ui/Card'
import Button from '@/components/ui/Button'
import { decodeBankFile, looksLikeCardBillPayment, parseBankFile, ParsedRow, ParseResult } from '@/lib/bank-import'
import { guessCategory } from '@/lib/categorize'
import { INCOME_CATEGORIES, SPENDING_CATEGORIES } from '@/lib/categories'
import { checkImport, importRows, ImportDestination } from '@/lib/actions/import'
import { formatCurrency, formatStatementMonth, getCurrentStatementMonthForCard } from '@/lib/utils'

interface CardOption {
  id: string
  name: string
  closingDay: number
  color: string
}

interface PreviewRow extends ParsedRow {
  selected: boolean
  category: string
  duplicate: boolean
  billPayment: boolean
}

const FORMAT_LABEL: Record<ParseResult['format'], string> = {
  ofx: 'OFX',
  'nubank-fatura': 'Fatura Nubank (CSV)',
  'nubank-conta': 'Extrato Nubank (CSV)',
  csv: 'CSV',
}

function shortDate(key: string) {
  const [y, m, d] = key.split('-')
  return `${d}/${m}/${y.slice(2)}`
}

export default function ImportWizard({ cards }: { cards: CardOption[] }) {
  const [target, setTarget] = useState<'card' | 'account'>(cards.length > 0 ? 'card' : 'account')
  const [cardId, setCardId] = useState(cards[0]?.id || '')
  const selectedCard = cards.find(card => card.id === cardId)
  const [statementMonth, setStatementMonth] = useState(() =>
    selectedCard ? formatStatementMonth(getCurrentStatementMonthForCard(selectedCard.closingDay)) : formatStatementMonth(new Date())
  )
  const [fileName, setFileName] = useState('')
  const [format, setFormat] = useState<ParseResult['format'] | null>(null)
  const [warnings, setWarnings] = useState<string[]>([])
  const [rows, setRows] = useState<PreviewRow[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<{ created: number } | null>(null)
  const [filter, setFilter] = useState<'all' | 'selected' | 'duplicates'>('all')

  const destination: ImportDestination = target === 'card'
    ? { kind: 'card', cardId, statementMonth }
    : { kind: 'account' }

  const reset = () => {
    setRows([])
    setFormat(null)
    setWarnings([])
    setFileName('')
    setDone(null)
    setError(null)
  }

  const buildPreview = async (parsed: ParsedRow[], dest: ImportDestination) => {
    if (parsed.length === 0) {
      setRows([])
      return
    }
    const checks = await checkImport(dest, parsed.map(row => ({ ...row })))
    setRows(parsed.map((row, index) => {
      const check = checks[index]
      const billPayment = dest.kind === 'account' && looksLikeCardBillPayment(row.description)
      const category = row.direction === 'in'
        ? guessCategory(row.description, 'income')
        : check?.historyCategory || guessCategory(row.baseDescription)
      const allowed = dest.kind === 'card' ? row.direction === 'out' : true
      return {
        ...row,
        category,
        duplicate: Boolean(check?.duplicate),
        billPayment,
        selected: allowed && !check?.duplicate && !billPayment,
      }
    }))
  }

  const handleFile = async (file: File) => {
    reset()
    setBusy(true)
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('Arquivo grande demais (máximo 5 MB).')
      const text = decodeBankFile(await file.arrayBuffer())
      const result = parseBankFile(file.name, text)
      setFileName(file.name)
      setFormat(result.format)
      setWarnings(result.warnings)
      if (result.rows.length === 0) {
        setError(result.warnings[0] || 'Não encontrei lançamentos nesse arquivo.')
        return
      }
      if (result.rows.length > 1000) throw new Error('O arquivo tem mais de 1000 lançamentos. Exporte um período menor.')
      await buildPreview(result.rows, destination)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui ler o arquivo')
    } finally {
      setBusy(false)
    }
  }

  // Trocar destino ou mês refaz a checagem de duplicados.
  const recheck = async (dest: ImportDestination) => {
    if (rows.length === 0) return
    setBusy(true)
    setError(null)
    try {
      await buildPreview(rows, dest)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao conferir')
    } finally {
      setBusy(false)
    }
  }

  const invertDirections = async () => {
    const flipped = rows.map(row => ({ ...row, direction: row.direction === 'out' ? 'in' as const : 'out' as const }))
    setBusy(true)
    try {
      await buildPreview(flipped, destination)
    } finally {
      setBusy(false)
    }
  }

  const update = (index: number, patch: Partial<PreviewRow>) => {
    setRows(current => current.map((row, i) => (i === index ? { ...row, ...patch } : row)))
  }

  const canSelect = (row: PreviewRow) => target === 'account' || row.direction === 'out'
  const chosen = rows.filter(row => row.selected && canSelect(row))
  const chosenOut = chosen.filter(row => row.direction === 'out').reduce((sum, row) => sum + Number(row.amount), 0)
  const chosenIn = chosen.filter(row => row.direction === 'in').reduce((sum, row) => sum + Number(row.amount), 0)

  const visible = useMemo(() => rows
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => filter === 'all' || (filter === 'selected' ? row.selected : row.duplicate)), [rows, filter])

  const submit = async () => {
    if (chosen.length === 0) return
    setBusy(true)
    setError(null)
    try {
      const result = await importRows(destination, chosen.map(row => ({
        date: row.date,
        description: row.description,
        baseDescription: row.baseDescription,
        amount: row.amount,
        direction: row.direction,
        installment: row.installment,
        externalId: row.externalId,
        category: row.category,
      })))
      setDone(result)
      setRows([])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao importar')
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <Card>
        <div className="text-center py-8">
          <div className="mx-auto mb-3 h-12 w-12 rounded-full bg-emerald-100 dark:bg-emerald-900/40 flex items-center justify-center">
            <svg className="h-6 w-6 text-emerald-600 dark:text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
          </div>
          <p className="text-lg font-semibold text-stone-900 dark:text-stone-100">{done.created} lançamento(s) importado(s)</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {target === 'card' && selectedCard ? (
              <Link href={`/cards/${selectedCard.id}?month=${statementMonth}`}><Button>Ver fatura do {selectedCard.name}</Button></Link>
            ) : (
              <Link href="/debit"><Button>Ver débitos</Button></Link>
            )}
            <Link href="/analytics"><Button variant="secondary">Ver análises</Button></Link>
            <Button variant="ghost" onClick={reset}>Importar outro arquivo</Button>
          </div>
        </div>
      </Card>
    )
  }

  return (
    <div className="space-y-5">
      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2" title="1. Para onde vão os lançamentos">
          <div className="grid sm:grid-cols-2 gap-2 mb-4">
            {([
              ['card', 'Fatura do cartão', 'Compras viram lançamentos da fatura, com parcelas'],
              ['account', 'Extrato da conta', 'Saídas viram débito; entradas viram receita'],
            ] as const).map(([value, title, text]) => (
              <button
                key={value}
                type="button"
                disabled={value === 'card' && cards.length === 0}
                onClick={() => {
                  setTarget(value)
                  recheck(value === 'card' ? { kind: 'card', cardId, statementMonth } : { kind: 'account' })
                }}
                className={`text-left rounded-xl border p-3.5 disabled:opacity-50 ${
                  target === value
                    ? 'border-primary-500 bg-primary-50/70 dark:bg-primary-950/30 ring-1 ring-primary-500'
                    : 'border-stone-200 dark:border-neutral-700 hover:border-stone-300 dark:hover:border-neutral-600'
                }`}
              >
                <p className="font-medium text-stone-900 dark:text-stone-100">{title}</p>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">{text}</p>
              </button>
            ))}
          </div>

          {target === 'card' && (
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block text-sm font-medium text-stone-700 dark:text-stone-300">
                Cartão
                <select
                  className="field mt-1.5"
                  value={cardId}
                  onChange={(e) => {
                    const next = cards.find(card => card.id === e.target.value)
                    setCardId(e.target.value)
                    const month = next ? formatStatementMonth(getCurrentStatementMonthForCard(next.closingDay)) : statementMonth
                    setStatementMonth(month)
                    recheck({ kind: 'card', cardId: e.target.value, statementMonth: month })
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
                  onChange={(e) => {
                    if (!e.target.value) return
                    setStatementMonth(e.target.value)
                    recheck({ kind: 'card', cardId, statementMonth: e.target.value })
                  }}
                />
                <span className="mt-1 block text-xs font-normal text-stone-500 dark:text-stone-400">Mês em que essa fatura fecha. Parcelas seguintes vão para os meses depois.</span>
              </label>
            </div>
          )}
        </Card>

        <Card title="2. Arquivo">
          <label className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center cursor-pointer ${busy ? 'opacity-60' : 'hover:border-primary-400 hover:bg-primary-50/40 dark:hover:bg-primary-950/20'} border-stone-300 dark:border-neutral-700`}>
            <svg className="h-8 w-8 text-stone-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" /></svg>
            <span className="text-sm font-medium text-stone-700 dark:text-stone-200">{fileName || 'Escolher arquivo .ofx ou .csv'}</span>
            {format && <span className="chip bg-stone-100 dark:bg-neutral-800 text-stone-600 dark:text-stone-300">{FORMAT_LABEL[format]}</span>}
            <input
              type="file"
              accept=".ofx,.qfx,.csv,.txt,text/csv"
              className="sr-only"
              disabled={busy || (target === 'card' && !cardId)}
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) handleFile(file)
                e.target.value = ''
              }}
            />
          </label>
          <p className="mt-3 text-xs text-stone-500 dark:text-stone-400">O arquivo é lido aqui no seu aparelho. Só vai para o sistema o que você marcar e confirmar.</p>
        </Card>
      </div>

      {error && <div className="rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 p-3 text-sm text-rose-700 dark:text-rose-300">{error}</div>}

      {rows.length > 0 && (
        <Card
          title="3. Confira e escolha o que importar"
          subtitle={`${rows.length} lançamentos no arquivo · ${rows.filter(row => row.duplicate).length} já existem no sistema`}
          action={<Button size="sm" variant="ghost" onClick={invertDirections} disabled={busy} title="Use se as compras apareceram como entrada">Inverter entrada/saída</Button>}
          padding={false}
        >
          <div className="px-5 pb-3 flex flex-wrap items-center gap-2 text-sm">
            {(['all', 'selected', 'duplicates'] as const).map(option => (
              <button
                key={option}
                type="button"
                onClick={() => setFilter(option)}
                className={`chip !px-3 !py-1 ${filter === option ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900' : 'bg-stone-100 text-stone-600 dark:bg-neutral-800 dark:text-stone-300'}`}
              >
                {option === 'all' ? 'Todos' : option === 'selected' ? 'Marcados' : 'Já existem'}
              </button>
            ))}
            <span className="flex-1" />
            <button type="button" className="text-primary-600 dark:text-primary-400 font-medium" onClick={() => setRows(current => current.map(row => ({ ...row, selected: canSelect(row) && !row.duplicate })))}>Marcar novos</button>
            <button type="button" className="text-stone-500 font-medium" onClick={() => setRows(current => current.map(row => ({ ...row, selected: false })))}>Desmarcar todos</button>
          </div>

          <div className="overflow-x-auto max-h-[60vh] overflow-y-auto border-t border-stone-100 dark:border-neutral-800">
            <table className="table-clean">
              <thead className="sticky top-0 bg-white dark:bg-neutral-900 z-10">
                <tr>
                  <th className="w-8"><span className="sr-only">Importar</span></th>
                  <th>Data</th>
                  <th>Descrição</th>
                  <th>Categoria</th>
                  <th className="!text-right">Valor</th>
                </tr>
              </thead>
              <tbody>
                {visible.map(({ row, index }) => {
                  const allowed = canSelect(row)
                  return (
                    <tr key={row.externalId + index} className={!row.selected ? 'opacity-60' : ''}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Importar ${row.description}`}
                          checked={row.selected && allowed}
                          disabled={!allowed}
                          onChange={(e) => update(index, { selected: e.target.checked })}
                          className="h-4 w-4 rounded border-stone-300 text-primary-600 focus:ring-primary-500"
                        />
                      </td>
                      <td className="whitespace-nowrap tabular-nums text-stone-500 dark:text-stone-400">{shortDate(row.date)}</td>
                      <td className="min-w-[14rem]">
                        <p className="font-medium text-stone-800 dark:text-stone-100">{row.installment ? row.baseDescription : row.description}</p>
                        <div className="mt-0.5 flex flex-wrap gap-1">
                          {row.installment && <span className="chip bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300">Parcela {row.installment.current}/{row.installment.total}</span>}
                          {row.duplicate && <span className="chip bg-stone-200 text-stone-600 dark:bg-neutral-800 dark:text-stone-400">Já existe</span>}
                          {row.billPayment && <span className="chip bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">Pagamento de fatura: registre no cartão</span>}
                          {target === 'card' && row.direction === 'in' && <span className="chip bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">Pagamento/estorno (não entra na fatura)</span>}
                          {target === 'account' && row.direction === 'in' && <span className="chip bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">Receita</span>}
                        </div>
                      </td>
                      <td>
                        {allowed && (
                          <select
                            aria-label="Categoria"
                            className="field !py-1.5 !text-xs min-w-[10rem]"
                            value={row.category}
                            onChange={(e) => update(index, { category: e.target.value })}
                          >
                            {(row.direction === 'in' ? INCOME_CATEGORIES : SPENDING_CATEGORIES).map(category => (
                              <option key={category} value={category}>{category}</option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td className={`text-right whitespace-nowrap tabular-nums font-medium ${row.direction === 'in' ? 'text-emerald-600 dark:text-emerald-400' : 'text-stone-900 dark:text-stone-100'}`}>
                        {row.direction === 'in' ? '+' : ''}{formatCurrency(row.amount)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <div className="sticky bottom-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 border-t border-stone-100 dark:border-neutral-800 bg-white dark:bg-neutral-900">
            <p className="text-sm text-stone-600 dark:text-stone-300">
              <strong>{chosen.length}</strong> marcados ·{' '}
              <span className="tabular-nums">saídas {formatCurrency(chosenOut)}</span>
              {chosenIn > 0 && <span className="tabular-nums"> · entradas {formatCurrency(chosenIn)}</span>}
            </p>
            <Button onClick={submit} loading={busy} disabled={chosen.length === 0}>
              Importar {chosen.length} lançamento(s)
            </Button>
          </div>
        </Card>
      )}

      {warnings.length > 0 && rows.length > 0 && (
        <details className="text-xs text-stone-500 dark:text-stone-400">
          <summary className="cursor-pointer">{warnings.length} linha(s) do arquivo ignoradas</summary>
          <ul className="mt-2 space-y-0.5">{warnings.slice(0, 30).map((warning, index) => <li key={index}>{warning}</li>)}</ul>
        </details>
      )}

      <Card title="Como pegar o arquivo no seu banco">
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 text-sm text-stone-600 dark:text-stone-300">
          <BankTip name="Nubank (cartão)" text="No app: Cartão de crédito → Faturas → escolha a fatura → Exportar fatura (CSV). Chega por e-mail." />
          <BankTip name="Nubank (conta)" text="No app: Conta → ícone de extrato → Pedir extrato → escolha o período e o formato CSV ou OFX." />
          <BankTip name="Inter" text="Extrato → Exportar → escolha o período e o formato OFX ou CSV." />
          <BankTip name="Itaú, Bradesco, Santander, BB, Caixa" text="No internet banking pelo computador: Extrato → Salvar/Exportar → formato OFX (às vezes chamado de “Money”)." />
          <BankTip name="C6, PicPay, Mercado Pago" text="Extrato → Exportar ou Enviar por e-mail → prefira OFX; se só tiver CSV, também funciona." />
          <BankTip name="Outros" text="Qualquer CSV com colunas de data, descrição e valor funciona. Se as compras aparecerem como entrada, use “Inverter entrada/saída”." />
        </div>
      </Card>
    </div>
  )
}

function BankTip({ name, text }: { name: string; text: string }) {
  return (
    <div className="rounded-xl bg-stone-50 dark:bg-neutral-800/50 p-3.5">
      <p className="font-medium text-stone-900 dark:text-stone-100">{name}</p>
      <p className="mt-1 text-xs leading-relaxed">{text}</p>
    </div>
  )
}
