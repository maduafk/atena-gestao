'use client'

import { addBrandLogo } from '@/lib/pdf-brand'
import { useState, useEffect } from 'react'
import * as XLSX from 'xlsx'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import Card from '@/components/ui/Card'
import Button from '@/components/ui/Button'
import { getMonthDetailData, MonthDetailData } from '@/lib/actions/dashboard'
import { formatCurrency } from '@/lib/utils'

interface MonthSpreadsheetProps {
  month: string
}

export default function MonthSpreadsheet({ month }: MonthSpreadsheetProps) {
  const [data, setData] = useState<MonthDetailData | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const loadData = async () => {
      setLoading(true)
      try {
        const result = await getMonthDetailData(month)
        setData(result)
      } catch (error) {
        console.error('Error loading spreadsheet data:', error)
      } finally {
        setLoading(false)
      }
    }
    loadData()
  }, [month])

  const formatDate = (dateStr: string) => {
    const [year, month, day] = dateStr.split('-')
    return `${day}/${month}`
  }

  const downloadExcel = () => {
    if (!data) return

    // Calculate totals
    const totalEntradas = data.summary.totalIncome + data.summary.billFunding
    const totalSaidas = data.summary.totalDebit + data.summary.totalCredit

    // Prepare data rows with separate columns for entrada/saída
    const rows = data.rows.map(row => ({
      'Data': formatDate(row.date),
      'Descrição': row.description,
      'Categoria': row.category,
      'Entrada': row.amount > 0 ? row.amount : '',
      'Saída': row.amount < 0 ? Math.abs(row.amount) : '',
    }))

    // Add empty rows and summary
    const summaryRows = [
      {},
      { 'Data': '', 'Descrição': 'RESUMO DO MÊS', 'Categoria': '', 'Entrada': '', 'Saída': '' },
      { 'Data': '', 'Descrição': 'Total Entradas', 'Categoria': '', 'Entrada': totalEntradas, 'Saída': '' },
      { 'Data': '', 'Descrição': 'Total Saídas', 'Categoria': '', 'Entrada': '', 'Saída': totalSaidas },
      ...(data.summary.billFunding > 0 ? [{ 'Data': '', 'Descrição': 'Entrou para pagar fatura (já nas entradas)', 'Categoria': '', 'Entrada': data.summary.billFunding, 'Saída': '' }] : []),
      ...(data.summary.openBills > 0 ? [{ 'Data': '', 'Descrição': 'Falta pagar da fatura (já no saldo)', 'Categoria': '', 'Entrada': '', 'Saída': data.summary.openBills }] : []),
      {},
      { 'Data': '', 'Descrição': 'Saldo Este Mês', 'Categoria': '', 'Entrada': data.summary.balance >= 0 ? data.summary.balance : '', 'Saída': data.summary.balance < 0 ? Math.abs(data.summary.balance) : '' },
      { 'Data': '', 'Descrição': 'Saldo Meses Anteriores', 'Categoria': '', 'Entrada': data.summary.previousBalance >= 0 ? data.summary.previousBalance : '', 'Saída': data.summary.previousBalance < 0 ? Math.abs(data.summary.previousBalance) : '' },
      { 'Data': '', 'Descrição': 'SALDO TOTAL', 'Categoria': '', 'Entrada': data.summary.accumulatedBalance >= 0 ? data.summary.accumulatedBalance : '', 'Saída': data.summary.accumulatedBalance < 0 ? Math.abs(data.summary.accumulatedBalance) : '' },
    ]

    const allData = [...rows, ...summaryRows]

    // Create workbook and worksheet
    const worksheet = XLSX.utils.json_to_sheet(allData)
    const workbook = XLSX.utils.book_new()
    
    // Set column widths
    worksheet['!cols'] = [
      { wch: 10 },  // Data
      { wch: 45 },  // Descrição
      { wch: 15 },  // Categoria
      { wch: 15 },  // Entrada
      { wch: 15 },  // Saída
    ]

    XLSX.utils.book_append_sheet(workbook, worksheet, 'Extrato')

    // Generate and download
    XLSX.writeFile(workbook, `extrato-${month}.xlsx`)
  }

  const downloadPDF = async () => {
    if (!data) return

    // Calculate totals
    const totalEntradas = data.summary.totalIncome + data.summary.billFunding
    const totalSaidas = data.summary.totalDebit + data.summary.totalCredit

    const doc = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: 'a4'
    })

    const pageWidth = doc.internal.pageSize.getWidth()
    const pageHeight = doc.internal.pageSize.getHeight()

    // Cores simples
    const darkGray: [number, number, number] = [51, 51, 51]
    const mediumGray: [number, number, number] = [128, 128, 128]

    // Formatação do mês
    const [ano, mes] = month.split('-')
    const meses = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
    const mesFormatado = `${meses[parseInt(mes) - 1]} de ${ano}`

    // Título simples
    doc.setTextColor(...darkGray)
    doc.setFontSize(22)
    doc.setFont('helvetica', 'bold')
    doc.text('Extrato Financeiro', 15, 20)
    await addBrandLogo(doc)

    // Linha separadora
    doc.setDrawColor(200, 200, 200)
    doc.setLineWidth(0.5)
    doc.line(15, 25, pageWidth - 15, 25)

    // Subtítulo
    doc.setFontSize(12)
    doc.setFont('helvetica', 'normal')
    doc.setTextColor(...mediumGray)
    doc.text(mesFormatado, 15, 33)
    doc.text(`Gerado em ${new Date().toLocaleDateString('pt-BR')}`, pageWidth - 15, 33, { align: 'right' })

    // Resumo em linha simples
    doc.setFontSize(10)
    doc.setTextColor(...darkGray)
    const resumoY = 45
    
    doc.setFont('helvetica', 'normal')
    doc.text('Entradas:', 15, resumoY)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(34, 139, 34)
    doc.text(`+ ${formatCurrency(totalEntradas.toString())}`, 40, resumoY)

    doc.setFont('helvetica', 'normal')
    doc.setTextColor(...darkGray)
    doc.text('Saídas:', 85, resumoY)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(178, 34, 34)
    doc.text(`- ${formatCurrency(totalSaidas.toString())}`, 105, resumoY)

    doc.setFont('helvetica', 'normal')
    doc.setTextColor(...darkGray)
    doc.text('Saldo Total:', 155, resumoY)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(data.summary.accumulatedBalance >= 0 ? 34 : 178, data.summary.accumulatedBalance >= 0 ? 139 : 34, data.summary.accumulatedBalance >= 0 ? 34 : 34)
    doc.text(`${data.summary.accumulatedBalance >= 0 ? '+' : '-'} ${formatCurrency(Math.abs(data.summary.accumulatedBalance).toString())}`, 185, resumoY)

    // Tabela de transações - estilo clean
    const tableData = data.rows.map(row => [
      formatDate(row.date),
      row.description,
      row.category,
      row.amount > 0 ? formatCurrency(row.amount.toString()) : '',
      row.amount < 0 ? formatCurrency(Math.abs(row.amount).toString()) : ''
    ])

    autoTable(doc, {
      startY: 55,
      head: [['Data', 'Descrição', 'Categoria', 'Entrada', 'Saída']],
      body: tableData,
      theme: 'plain',
      headStyles: {
        fillColor: [255, 255, 255],
        textColor: darkGray,
        fontStyle: 'bold',
        fontSize: 9,
        cellPadding: 4,
        lineWidth: 0.1,
        lineColor: [200, 200, 200]
      },
      bodyStyles: {
        textColor: [80, 80, 80],
        fontSize: 9,
        cellPadding: 3,
        lineWidth: 0.1,
        lineColor: [230, 230, 230]
      },
      columnStyles: {
        0: { cellWidth: 22, halign: 'center' },
        1: { cellWidth: 110 },
        2: { cellWidth: 35, halign: 'center' },
        3: { cellWidth: 30, halign: 'right' },
        4: { cellWidth: 30, halign: 'right' }
      },
      margin: { left: 15, right: 15 },
      didParseCell: function(data) {
        if (data.section === 'body') {
          if (data.column.index === 3 && data.cell.raw) {
            data.cell.styles.textColor = [34, 139, 34]
          }
          if (data.column.index === 4 && data.cell.raw) {
            data.cell.styles.textColor = [178, 34, 34]
          }
        }
      }
    })

    // Footer discreto
    doc.setTextColor(...mediumGray)
    doc.setFontSize(8)
    doc.setFont('helvetica', 'normal')
    doc.text('Cash.exe', pageWidth / 2, pageHeight - 10, { align: 'center' })

    doc.save(`extrato-${month}.pdf`)
  }

  if (loading) {
    return (
      <Card>
        <div className="animate-pulse space-y-3">
          <div className="flex justify-between items-center mb-4">
            <div className="h-6 bg-stone-200 dark:bg-neutral-800 rounded w-48" />
            <div className="h-9 bg-stone-200 dark:bg-neutral-800 rounded w-32" />
          </div>
          {[...Array(6)].map((_, i) => (
            <div key={i} className="h-10 bg-stone-100 dark:bg-neutral-800/60 rounded" />
          ))}
        </div>
      </Card>
    )
  }

  if (!data) {
    return (
      <Card>
        <div className="text-center py-8 text-stone-500 dark:text-stone-400">Erro ao carregar dados</div>
      </Card>
    )
  }

  const totalEntradas = data.summary.totalIncome + data.summary.billFunding
  const totalSaidas = data.summary.totalDebit + data.summary.totalCredit
  const typeChip: Record<string, string> = {
    'Receita': 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
    'Débito': 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
    'Cartão de Crédito': 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300',
    'Pagamento Cartão': 'bg-stone-100 text-stone-600 dark:bg-neutral-800 dark:text-stone-300',
    'Para pagar fatura': 'bg-primary-400/20 text-primary-800 dark:text-primary-300',
  }

  return (
    <Card padding={false}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-5 pb-4">
        <div>
          <h2 className="font-semibold text-stone-900 dark:text-stone-100">Extrato do mês</h2>
          <p className="text-xs text-stone-500 dark:text-stone-400">{data.rows.length} lançamentos</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={downloadExcel}>Excel</Button>
          <Button variant="secondary" size="sm" onClick={downloadPDF}>PDF</Button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 px-5 pb-5">
        <div className="rounded-xl border border-black/[0.06] dark:border-white/[0.06] bg-stone-50/80 dark:bg-white/[0.02] p-4">
          <p className="eyebrow">Entradas</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">+{formatCurrency(totalEntradas.toString())}</p>
          <div className="mt-2 space-y-0.5 text-xs text-stone-500 dark:text-stone-400">
            <p className="flex justify-between"><span>Receitas</span><span className="tabular-nums">{formatCurrency(data.summary.totalIncome.toString())}</span></p>
            {data.summary.billFunding > 0 && (
              <p className="flex justify-between" title="Fatura paga sem receita anotada para cobrir: o dinheiro entrou de algum lugar só para pagar a fatura">
                <span>Para pagar fatura</span><span className="tabular-nums">{formatCurrency(data.summary.billFunding.toString())}</span>
              </p>
            )}
          </div>
        </div>
        <div className="rounded-xl border border-black/[0.06] dark:border-white/[0.06] bg-stone-50/80 dark:bg-white/[0.02] p-4">
          <p className="eyebrow">Saídas</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-rose-600 dark:text-rose-400">-{formatCurrency(totalSaidas.toString())}</p>
          <div className="mt-2 space-y-0.5 text-xs text-stone-500 dark:text-stone-400">
            {data.summary.totalCredit > 0 && <p className="flex justify-between"><span>Cartão de crédito</span><span className="tabular-nums">{formatCurrency(data.summary.totalCredit.toString())}</span></p>}
            <p className="flex justify-between"><span>Débito</span><span className="tabular-nums">{formatCurrency(data.summary.totalDebit.toString())}</span></p>
          </div>
        </div>
        <div className="rounded-xl border border-black/[0.06] dark:border-white/[0.06] bg-stone-50/80 dark:bg-white/[0.02] p-4">
          <p className="eyebrow">Saldo</p>
          <p className={`mt-1 text-xl font-semibold tabular-nums ${data.summary.accumulatedBalance >= 0 ? 'text-stone-900 dark:text-stone-50' : 'text-rose-600 dark:text-rose-400'}`}>
            {formatCurrency(data.summary.accumulatedBalance.toString())}
          </p>
          <div className="mt-2 space-y-0.5 text-xs text-stone-500 dark:text-stone-400">
            {data.summary.previousBalance !== 0 && (
              <p className="flex justify-between"><span>Meses anteriores</span><span className="tabular-nums">{formatCurrency(data.summary.previousBalance.toString())}</span></p>
            )}
            <p className="flex justify-between"><span>Este mês</span><span className="tabular-nums">{formatCurrency(data.summary.balance.toString())}</span></p>
            {data.summary.totalPayments > 0 && (
              <p className="flex justify-between"><span>Pago de fatura</span><span className="tabular-nums">{formatCurrency(data.summary.totalPayments.toString())}</span></p>
            )}
            {data.summary.openBills > 0 && (
              <p className="flex justify-between text-amber-600 dark:text-amber-400"><span>Falta pagar da fatura</span><span className="tabular-nums">-{formatCurrency(data.summary.openBills.toString())}</span></p>
            )}
          </div>
        </div>
      </div>

      {data.rows.length === 0 ? (
        <div className="text-center py-10 text-sm text-stone-500 dark:text-stone-400 border-t border-stone-100 dark:border-neutral-800">Nenhum lançamento neste mês</div>
      ) : (
        <div className="overflow-x-auto border-t border-stone-100 dark:border-neutral-800">
          <table className="table-clean">
            <thead>
              <tr>
                <th>Data</th>
                <th>Descrição</th>
                <th>Tipo</th>
                <th className="!text-right">Entrada</th>
                <th className="!text-right">Saída</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row, index) => (
                <tr key={index}>
                  <td className="whitespace-nowrap tabular-nums text-stone-500 dark:text-stone-400">{formatDate(row.date)}</td>
                  <td className="max-w-xs"><p className="truncate">{row.description}</p></td>
                  <td><span className={`chip ${typeChip[row.type] || typeChip['Pagamento Cartão']}`}>{row.category}</span></td>
                  <td className="text-right tabular-nums font-medium text-emerald-600 dark:text-emerald-400">
                    {row.amount > 0 ? `+${formatCurrency(row.amount.toString())}` : ''}
                  </td>
                  <td className="text-right tabular-nums font-medium text-stone-900 dark:text-stone-100">
                    {row.amount < 0 ? formatCurrency(Math.abs(row.amount).toString()) : ''}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3}>Total</td>
                <td className="text-right tabular-nums text-emerald-600 dark:text-emerald-400">+{formatCurrency(totalEntradas.toString())}</td>
                <td className="text-right tabular-nums">-{formatCurrency(totalSaidas.toString())}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Card>
  )
}
