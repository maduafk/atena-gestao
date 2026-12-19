'use client'

import { useState, useEffect } from 'react'
import { useRouter, useSearchParams, useParams } from 'next/navigation'
import Link from 'next/link'
import Navbar from '@/components/Navbar'
import CardDebitPanel from '@/components/CardDebitPanel'
import CardArt from '@/components/CardArt'
import LoanDetailModal from '@/components/LoanDetailModal'
import MonthSelector from '@/components/MonthSelector'
import Card, { CardStat } from '@/components/ui/Card'
import Button from '@/components/ui/Button'
import Input from '@/components/ui/Input'
import Select from '@/components/ui/Select'
import { SPENDING_CATEGORIES, categoryOptions } from '@/lib/categories'
import Modal from '@/components/ui/Modal'
import ConfirmModal from '@/components/ui/ConfirmModal'
import { getCard, deleteCard, CardData } from '@/lib/actions/cards'
import { createPurchase, getInstallmentsForStatement, deletePurchase, updatePurchaseDetails, getCardAvailability, InstallmentData } from '@/lib/actions/purchases'
import { getStatementSummary, createPayment, getPaymentsForStatement, deletePayment, PaymentData, StatementSummary } from '@/lib/actions/payments'
import { createLoan, getLoansForCard, registerLoanPayment, deleteLoan, LoanData, getLoansSummaryByBorrower, getBorrowerNames } from '@/lib/actions/loans'
import { getUserSettings } from '@/lib/actions/settings'
import { getCurrentSession } from '@/lib/actions/auth'
import { formatCurrency, formatDateDisplay, formatStatementMonth, getClosingDate, getDueDate, parseStatementMonth, getCurrentStatementMonthForCard } from '@/lib/utils'

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  pix: 'PIX',
  boleto: 'Boleto',
  debito: 'Débito em conta',
  other: 'Outro',
  auto: 'Automático (venceu)',
  'auto-confirmed': 'Automático (confirmado)',
}

export default function CardDetailPage() {
  const params = useParams<{ id: string }>()
  const searchParams = useSearchParams()
  const router = useRouter()
  
  const [card, setCard] = useState<CardData | null>(null)
  const [currentMonth, setCurrentMonth] = useState<string>(searchParams.get('month') || '')
  const [summary, setSummary] = useState<StatementSummary | null>(null)
  const [installments, setInstallments] = useState<InstallmentData[]>([])
  const [payments, setPayments] = useState<PaymentData[]>([])
  const [loading, setLoading] = useState(true)

  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false)
  const [paymentModalOpen, setPaymentModalOpen] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [availability, setAvailability] = useState<{ used: string; available: string } | null>(null)
  const [editingPurchase, setEditingPurchase] = useState<InstallmentData | null>(null)
  const [paymentToDelete, setPaymentToDelete] = useState<PaymentData | null>(null)

  // Delete confirmation states
  const [deleteCardModalOpen, setDeleteCardModalOpen] = useState(false)
  const [deletePurchaseModalOpen, setDeletePurchaseModalOpen] = useState(false)
  const [purchaseToDelete, setPurchaseToDelete] = useState<InstallmentData | null>(null)
  const [deleting, setDeleting] = useState(false)

  // Loans states
  const [loansEnabled, setLoansEnabled] = useState(false)
  const [activeTab, setActiveTab] = useState<'fatura' | 'emprestimos'>('fatura')
  const [loans, setLoans] = useState<LoanData[]>([])
  const [borrowersSummary, setBorrowersSummary] = useState<{ borrowerName: string, totalOwed: string, loanCount: number }[]>([])
  const [borrowerNames, setBorrowerNames] = useState<string[]>([])
  const [loanModalOpen, setLoanModalOpen] = useState(false)
  const [loanFilter, setLoanFilter] = useState<'open' | 'paid' | 'all'>('open')
  const visibleLoans = loans.filter(loan => loanFilter === 'all' || (loan.status === 'paid') === (loanFilter === 'paid'))
  const [loanPaymentModalOpen, setLoanPaymentModalOpen] = useState(false)
  const [selectedLoan, setSelectedLoan] = useState<LoanData | null>(null)
  const [deleteLoanModalOpen, setDeleteLoanModalOpen] = useState(false)
  const [loanToDelete, setLoanToDelete] = useState<LoanData | null>(null)
  const [openLoanId, setOpenLoanId] = useState<string | null>(null)
  const [selectedBorrower, setSelectedBorrower] = useState<string>('')
  const [isAdmin, setIsAdmin] = useState(false)
  const [side, setSide] = useState<'credit' | 'debit'>(searchParams.get('lado') === 'debito' ? 'debit' : 'credit')

  const cardId = params.id
  // Compra de empréstimo ("[Empréstimo] Maria: Geladeira"): edita pessoa e item separados.
  const editingLoanMatch = editingPurchase?.description.match(/^\[Empréstimo\] ([^:]+):(.*)$/)
  const editingLoan = editingLoanMatch ? { personName: editingLoanMatch[1].trim(), detail: editingLoanMatch[2].trim() } : null

  // Load settings to check if loans are enabled
  useEffect(() => {
    const loadSettings = async () => {
      try {
        const settings = await getUserSettings()
        setLoansEnabled(settings.enableLoans)
      } catch (error) {
        console.error('Error loading settings:', error)
      }
    }
    loadSettings()
    getCurrentSession().then(session => setIsAdmin(session?.isAdmin ?? false))
  }, [])

  // Load card first to get closing day, then determine current statement month
  useEffect(() => {
    const loadCard = async () => {
      const cardData = await getCard(cardId)
      setCard(cardData)
      
      // If no month in URL, calculate current statement month based on card's closing day
      if (!searchParams.get('month') && (cardData?.kind === 'debit' || (cardData?.kind === 'both' && side === 'debit'))) {
        setCurrentMonth(formatStatementMonth(new Date()))
      } else if (!searchParams.get('month') && cardData) {
        const statementMonth = getCurrentStatementMonthForCard(cardData.closingDay)
        setCurrentMonth(formatStatementMonth(statementMonth))
      } else if (searchParams.get('month')) {
        setCurrentMonth(searchParams.get('month')!)
      } else {
        // Fallback to current calendar month
        setCurrentMonth(formatStatementMonth(new Date()))
      }
    }
    loadCard()
  }, [cardId, searchParams])

  const loadData = async () => {
    if (!currentMonth || !card) return
    
    try {
      const basePromises = [
        getStatementSummary(cardId, currentMonth),
        getInstallmentsForStatement(cardId, currentMonth),
        getPaymentsForStatement(cardId, currentMonth),
        getCardAvailability(cardId),
      ]
      
      const [summaryData, installmentsData, paymentsData, availabilityData] = await Promise.all(basePromises)
      
      setSummary(summaryData as StatementSummary)
      setInstallments(installmentsData as InstallmentData[])
      setPayments(paymentsData as PaymentData[])
      setAvailability(availabilityData as { used: string; available: string })
      
      // Load loans only if enabled
      if (loansEnabled) {
        const [loansData, borrowersData, names] = await Promise.all([
          getLoansForCard(cardId),
          getLoansSummaryByBorrower(cardId),
          getBorrowerNames(), // Busca de todos os cartões para autocomplete global
        ])
        setLoans(loansData)
        setBorrowersSummary(borrowersData)
        setBorrowerNames(names)
      }
    } catch (error) {
      console.error('Error loading data:', error)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (currentMonth && card) {
      setLoading(true)
      loadData()
    }
  }, [cardId, currentMonth, card, loansEnabled])

  const handlePurchaseSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setFormError(null)
    setSubmitting(true)

    const formData = new FormData(e.currentTarget)
    const data = {
      cardId: cardId,
      description: formData.get('description') as string,
      amountTotal: formData.get('amountTotal') as string,
      purchaseDate: formData.get('purchaseDate') as string,
      installments: parseInt(formData.get('installments') as string),
      category: formData.get('category') as string,
    }

    try {
      await createPurchase(data)
      setPurchaseModalOpen(false)
      loadData()
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Erro ao registrar compra')
    } finally {
      setSubmitting(false)
    }
  }

  const handlePaymentSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setFormError(null)
    setSubmitting(true)

    const formData = new FormData(e.currentTarget)
    const data = {
      cardId: cardId,
      statementMonth: currentMonth,
      amount: formData.get('amount') as string,
      paymentDate: formData.get('paymentDate') as string,
      method: formData.get('method') as string,
      note: formData.get('note') as string,
    }

    try {
      await createPayment(data)
      setPaymentModalOpen(false)
      loadData()
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Erro ao registrar pagamento')
    } finally {
      setSubmitting(false)
    }
  }

  const handleLoanSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setFormError(null)
    setSubmitting(true)

    const formData = new FormData(e.currentTarget)
    const data = {
      cardId: cardId,
      borrowerName: formData.get('borrowerName') as string,
      description: formData.get('description') as string,
      amount: formData.get('amount') as string,
      loanDate: formData.get('loanDate') as string,
      installments: parseInt(formData.get('installments') as string) || 1,
    }

    try {
      await createLoan(data)
      setLoanModalOpen(false)
      setSelectedBorrower('')
      loadData()
      router.refresh()
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Erro ao registrar empréstimo')
    } finally {
      setSubmitting(false)
    }
  }

  const handleLoanPaymentSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!selectedLoan) return
    
    setFormError(null)
    setSubmitting(true)

    const formData = new FormData(e.currentTarget)
    const data = {
      loanId: selectedLoan.id,
      amount: formData.get('amount') as string,
    }

    try {
      await registerLoanPayment(data)
      setLoanPaymentModalOpen(false)
      setSelectedLoan(null)
      loadData()
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Erro ao registrar pagamento')
    } finally {
      setSubmitting(false)
    }
  }

  if (!card || !currentMonth || loading) {
    return (
      <div className="min-h-screen">
        <Navbar isAdmin={isAdmin} />
        <main className="max-w-7xl mx-auto px-4 py-6">
          <div className="animate-pulse space-y-4">
            <div className="h-8 bg-stone-200 dark:bg-neutral-800 rounded w-48" />
            <div className="h-32 bg-stone-200 dark:bg-neutral-800 rounded-2xl" />
            <div className="h-64 bg-stone-200 dark:bg-neutral-800 rounded-2xl" />
          </div>
        </main>
      </div>
    )
  }

  const monthDate = parseStatementMonth(currentMonth)
  const closingDate = getClosingDate(monthDate, card.closingDay)
  const dueDate = getDueDate(monthDate, card.closingDay, card.dueDay)
  const openTotal = Number(summary?.openTotal || 0)

  // Format month name in Portuguese
  const monthNames = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 
                      'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
  // Cartão que passa nos dois: cada lado na sua aba. A fatura tem o mês dela; o débito segue o calendário.
  const changeSide = (next: 'credit' | 'debit') => {
    setSide(next)
    if (!searchParams.get('month')) setCurrentMonth(formatStatementMonth(next === 'debit' ? new Date() : getCurrentStatementMonthForCard(card.closingDay)))
  }
  const sideTabs = card.kind === 'both' && (
    <div className="mb-5 flex w-fit gap-1 rounded-xl bg-black/[0.04] dark:bg-white/[0.05] p-1" role="tablist">
      {([['credit', 'Crédito'], ['debit', 'Débito']] as const).map(([value, label]) => (
        <button
          key={value}
          type="button"
          role="tab"
          aria-selected={side === value}
          onClick={() => changeSide(value)}
          className={`rounded-lg px-4 py-1.5 text-sm font-medium ${side === value ? 'bg-white dark:bg-neutral-800 text-ink dark:text-stone-50 shadow-sm' : 'text-stone-500 dark:text-stone-400 hover:text-ink dark:hover:text-stone-100'}`}
        >
          {label}
        </button>
      ))}
    </div>
  )

  if (card.kind === 'debit' || (card.kind === 'both' && side === 'debit')) {
    return (
      <div className="min-h-screen">
        <Navbar isAdmin={isAdmin} />
        <main className="max-w-7xl mx-auto px-4 py-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div className="flex items-center gap-3">
              <Link href="/cards" className="p-2 hover:bg-black/[0.05] dark:hover:bg-white/[0.07] rounded-lg" aria-label="Voltar para os cartões">
                <svg className="w-5 h-5 text-stone-600 dark:text-stone-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
              </Link>
              <div className="w-20 sm:w-24 shrink-0"><CardArt design={card.design} color={card.color} className="!rounded-lg" /></div>
              <div>
                <h1 className="text-2xl font-bold text-stone-800 dark:text-white">{card.name}</h1>
                <p className="text-sm text-stone-500 dark:text-stone-400">{card.kind === 'debit' ? 'Cartão de débito' : 'Crédito e débito'}</p>
              </div>
            </div>
            <MonthSelector currentMonth={currentMonth} />
          </div>
          {sideTabs}
          <CardDebitPanel cardId={card.id} month={currentMonth} />
        </main>
      </div>
    )
  }

  const displayMonth = `${monthNames[monthDate.getMonth()]} de ${monthDate.getFullYear()}`

  return (
    <div className="min-h-screen">
      <Navbar isAdmin={isAdmin} />
      <main className="max-w-7xl mx-auto px-4 py-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div className="flex items-center gap-3">
            <Link 
              href="/cards" 
              className="p-2 hover:bg-gray-200 dark:hover:bg-gray-700 rounded-lg transition-colors"
            >
              <svg className="w-5 h-5 text-gray-600 dark:text-stone-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </Link>
            <div className="w-20 sm:w-24 shrink-0">
              <CardArt design={card.design} color={card.color} className="!rounded-lg" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-stone-800 dark:text-white">{card.name}</h1>
              <p className="text-sm text-stone-500 dark:text-stone-400">
                Limite: {formatCurrency(card.creditLimit)}
                {availability && (
                  <span> · Usado {formatCurrency(availability.used)} · Disponível {formatCurrency(availability.available)}</span>
                )}
              </p>
            </div>
            <button
              onClick={() => setDeleteCardModalOpen(true)}
              className="p-2 hover:bg-red-100 dark:hover:bg-red-900/30 rounded-lg transition-colors ml-2"
              title="Excluir cartão"
            >
              <svg className="w-5 h-5 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
            </button>
          </div>
          <MonthSelector currentMonth={currentMonth} />
        </div>
        {actionError && (
          <p className="mb-4 text-sm text-rose-600 dark:text-rose-400">{actionError}</p>
        )}

        {sideTabs}

        {/* Current Month Banner */}
        <div className="relative isolate overflow-hidden bg-ink text-white ring-1 ring-white/[0.06] shadow-soft-lg rounded-2xl p-4 sm:p-5 mb-6 flex items-center justify-between gap-3">
          <div aria-hidden="true" className="pointer-events-none absolute -top-20 -left-10 -z-10 h-48 w-48 rounded-full bg-primary-400/20 blur-3xl" />
          <img src="/brand/coins-white.png" alt="" aria-hidden="true" className="pointer-events-none absolute right-36 -bottom-8 -z-10 hidden sm:block h-24 w-24 -rotate-12 opacity-[0.1]" />
          <div className="min-w-0">
            <p className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-white/55">Visualizando fatura de</p>
            <p className="mt-0.5 font-display text-xl sm:text-2xl font-semibold tracking-[-0.02em] first-letter:uppercase">{displayMonth}</p>
          </div>
          <div className="text-right shrink-0 rounded-xl bg-primary-400 text-ink px-3 py-2 shadow-[inset_0_1px_0_rgb(255_255_255/0.4)]">
            <p className="font-mono text-[10px] uppercase tracking-wider text-ink/60">Vencimento</p>
            <p className="font-display text-base sm:text-lg font-semibold tabular-nums">{formatDateDisplay(dueDate)}</p>
          </div>
        </div>

        {/* Summary */}
        <Card className="mb-6">
          {openTotal <= 0 && Number(summary?.paidTotal || 0) > 0 ? (
            // Fatura quitada - layout simplificado
            <div className="text-center py-4">
              <div className="inline-flex items-center justify-center w-16 h-16 bg-green-100 dark:bg-green-900/50 rounded-full mb-4">
                <svg className="w-8 h-8 text-green-600 dark:text-green-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <h3 className="text-xl font-bold text-green-800 dark:text-green-400 mb-1">Fatura Quitada!</h3>
              <p className="text-gray-600 dark:text-stone-300">Você pagou <span className="font-semibold">{formatCurrency(summary?.paidTotal || '0')}</span> antecipadamente</p>
              <p className="text-stone-500 dark:text-stone-400 mt-2">Total gasto no mês: <span className="font-semibold text-gray-700 dark:text-gray-200">{formatCurrency(summary?.statementTotal || '0')}</span></p>
              <div className="flex justify-center gap-8 mt-4 text-sm text-stone-500 dark:text-stone-400">
                <span>Fechamento: {formatDateDisplay(closingDate)}</span>
                <span>Vencimento: {formatDateDisplay(dueDate)}</span>
              </div>
            </div>
          ) : (
            // Fatura em aberto - layout normal
            <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
              <CardStat label="Total da Fatura" value={formatCurrency(summary?.statementTotal || '0')} />
              <CardStat label="Total Pago" value={formatCurrency(summary?.paidTotal || '0')} variant="success" />
              <CardStat 
                label="Em Aberto" 
                value={formatCurrency(summary?.openTotal || '0')} 
                variant={openTotal > 0 ? 'warning' : 'success'} 
              />
              <CardStat label="Fechamento" value={formatDateDisplay(closingDate)} />
              <CardStat label="Vencimento" value={formatDateDisplay(dueDate)} />
            </div>
          )}
        </Card>

        {/* Actions */}
        <div className="flex flex-wrap gap-2 sm:gap-3 mb-6">
          <Button onClick={() => { setFormError(null); setPurchaseModalOpen(true) }}>
            <svg className="w-5 h-5 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            Nova Compra
          </Button>
          <Button 
            variant="secondary" 
            onClick={() => { setFormError(null); setPaymentModalOpen(true) }}
            disabled={openTotal <= 0}
          >
            <svg className="w-5 h-5 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2z" />
            </svg>
            Registrar Pagamento
          </Button>
          <Link href="/import" className="inline-flex">
            <Button variant="ghost">Importar fatura</Button>
          </Link>
          <Link href="/reconcile" className="inline-flex">
            <Button variant="ghost">Conferir com empréstimos</Button>
          </Link>
        </div>

        {/* Tabs - only show if loans are enabled */}
        {loansEnabled && (
          <div className="flex border-b border-stone-200 dark:border-neutral-700 mb-6">
            <button
              onClick={() => setActiveTab('fatura')}
              className={`px-4 py-2 font-medium text-sm border-b-2 transition-colors ${
                activeTab === 'fatura'
                  ? 'border-primary-600 text-primary-600'
                  : 'border-transparent text-stone-500 hover:text-gray-700'
              }`}
            >
              Fatura
            </button>
            <button
              onClick={() => setActiveTab('emprestimos')}
              className={`px-4 py-2 font-medium text-sm border-b-2 transition-colors flex items-center gap-2 ${
                activeTab === 'emprestimos'
                  ? 'border-primary-600 text-primary-600'
                  : 'border-transparent text-stone-500 hover:text-gray-700'
              }`}
            >
              Empréstimos
              {borrowersSummary.length > 0 && (
                <span className="bg-orange-100 text-orange-700 text-xs px-2 py-0.5 rounded-full">
                  {borrowersSummary.length}
                </span>
              )}
            </button>
          </div>
        )}

        {(!loansEnabled || activeTab === 'fatura') ? (
        <div className="grid lg:grid-cols-2 gap-6">
          {/* Installments */}
          <Card title="Parcelas da Fatura" subtitle={`${installments.length} parcelas`}>
            {installments.length === 0 ? (
              <div className="text-center py-8 text-stone-500 dark:text-stone-400">
                Nenhuma parcela neste mês
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="table-clean">
                  <thead>
                    <tr className="border-b border-stone-100 dark:border-neutral-800 dark:border-neutral-800">
                      <th className="text-left py-2 font-medium text-stone-500 dark:text-stone-400">Descrição</th>
                      <th className="text-center py-2 font-medium text-stone-500 dark:text-stone-400">Parcela</th>
                      <th className="text-right py-2 font-medium text-stone-500 dark:text-stone-400">Valor</th>
                      <th className="text-center py-2 font-medium text-stone-500 dark:text-stone-400">Status</th>
                      <th className="text-center py-2 font-medium text-stone-500 dark:text-stone-400"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {installments.map((inst) => (
                      <tr key={inst.id} className="border-b border-stone-100 dark:border-neutral-800 dark:border-neutral-800 group">
                        <td className="py-2">
                          <p className="font-medium text-stone-800 dark:text-white">{inst.description}</p>
                          <p className="text-xs text-stone-500 dark:text-stone-400">{formatDateDisplay(inst.purchaseDate)} · {inst.category}</p>
                        </td>
                        <td className="py-2 text-center text-gray-600 dark:text-stone-300">
                          {inst.installmentNumber}/{inst.totalInstallments}
                        </td>
                        <td className="py-3 text-right font-medium tabular-nums text-stone-800 dark:text-stone-100">
                          {formatCurrency(inst.amount)}
                        </td>
                        <td className="py-2 text-center">
                          <span className={`text-xs px-2 py-1 rounded-full ${
                            inst.status === 'paid' 
                              ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300' 
                              : 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-300'
                          }`}>
                            {inst.status === 'paid' ? 'Pago' : 'Aberto'}
                          </span>
                        </td>
                        <td className="py-2 text-center">
                          <div className="flex gap-1 justify-center">
                          <button
                            onClick={() => {
                              setEditingPurchase(inst)
                              setFormError(null)
                            }}
                            className="p-1.5 hover:bg-stone-200 dark:hover:bg-neutral-700 rounded-md"
                            title="Editar descrição e categoria"
                          >
                            <svg className="w-4 h-4 text-stone-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                            </svg>
                          </button>
                          <button
                            onClick={() => {
                              setPurchaseToDelete(inst)
                              setDeletePurchaseModalOpen(true)
                            }}
                            className="p-1.5 hover:bg-red-100 dark:hover:bg-red-900 rounded-md"
                            title="Excluir compra"
                          >
                            <svg className="w-4 h-4 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                            </svg>
                          </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {/* Payments */}
          <Card title="Pagamentos" subtitle={`${payments.length} pagamentos`}>
            {payments.length === 0 ? (
              <div className="text-center py-8 text-stone-500 dark:text-stone-400">
                Nenhum pagamento registrado
              </div>
            ) : (
              <div className="space-y-3">
                {payments.map((payment) => (
                  <div key={payment.id} className="flex items-center justify-between p-3 bg-stone-50 dark:bg-neutral-900 rounded-lg">
                    <div>
                      <p className="font-medium text-stone-800 dark:text-stone-100 tabular-nums">{formatCurrency(payment.amount)}</p>
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        {formatDateDisplay(payment.paymentDate)} • {PAYMENT_METHOD_LABELS[payment.method] ?? payment.method}
                      </p>
                      {payment.note && (
                        <p className="text-xs text-stone-400 mt-1">{payment.note}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setPaymentToDelete(payment)}
                      className="text-xs px-2 py-1 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-900/30"
                    >
                      Estornar
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
        ) : (
        /* Loans Tab */
        <div className="space-y-5">
          <Card padding={false}>
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 p-5">
              <div className="max-w-2xl">
                <p className="eyebrow">Empréstimos neste cartão</p>
                <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">
                  Quando alguém usa o seu cartão, registre aqui: o valor entra na fatura nas parcelas que você escolher e aparece em{' '}
                  <Link href="/people" className="font-medium text-ink dark:text-stone-100 underline decoration-primary-400 decoration-2 underline-offset-2">Cobranças</Link>{' '}
                  para você cobrar.
                </p>
                <p className="mt-1.5 text-xs text-stone-500 dark:text-stone-400">
                  Parcelas de faturas que já passaram contam como pagas. Se a pessoa não pagou alguma, marque &quot;não pagou&quot; em Cobranças.
                </p>
              </div>
              <Button onClick={() => { setSelectedBorrower(''); setFormError(null); setLoanModalOpen(true) }} className="shrink-0">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" /></svg>
                Novo empréstimo
              </Button>
            </div>

            {borrowersSummary.length > 0 && (
              <div className="flex flex-wrap gap-2 px-5 pb-5">
                {borrowersSummary.map((borrower) => (
                  <div key={borrower.borrowerName} className="flex items-center gap-2.5 rounded-xl border border-black/[0.07] dark:border-white/[0.07] bg-stone-50/80 dark:bg-white/[0.02] pl-2 pr-1 py-1">
                    <span className="h-7 w-7 rounded-full bg-primary-400/20 text-primary-800 dark:text-primary-300 flex items-center justify-center text-xs font-bold">
                      {borrower.borrowerName.charAt(0).toUpperCase()}
                    </span>
                    <span className="text-sm">
                      <span className="font-medium text-stone-900 dark:text-stone-100">{borrower.borrowerName}</span>
                      <span className="text-stone-500 dark:text-stone-400"> deve </span>
                      <span className="font-semibold tabular-nums text-amber-600 dark:text-amber-400">{formatCurrency(borrower.totalOwed)}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => { setSelectedBorrower(borrower.borrowerName); setFormError(null); setLoanModalOpen(true) }}
                      className="h-7 w-7 rounded-lg flex items-center justify-center text-stone-500 hover:bg-black/[0.05] dark:hover:bg-white/[0.06] hover:text-ink dark:hover:text-white"
                      title={`Novo empréstimo para ${borrower.borrowerName}`}
                      aria-label={`Novo empréstimo para ${borrower.borrowerName}`}
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" /></svg>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card padding={false}>
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-3">
              <div className="segmented" role="tablist" aria-label="Filtrar empréstimos">
                {([['open', 'Em aberto'], ['paid', 'Quitados'], ['all', 'Todos']] as const).map(([value, label]) => (
                  <button key={value} type="button" role="tab" aria-selected={loanFilter === value} onClick={() => setLoanFilter(value)}>
                    {label} <span className="tabular-nums text-stone-400">{value === 'all' ? loans.length : loans.filter(loan => (loan.status === 'paid') === (value === 'paid')).length}</span>
                  </button>
                ))}
              </div>
            </div>
            {visibleLoans.length === 0 ? (
              <div className="text-center px-5 pb-8 pt-4 text-sm text-stone-500 dark:text-stone-400">
                {loans.length === 0 ? 'Nenhum empréstimo neste cartão ainda.' : loanFilter === 'open' ? 'Ninguém está devendo nada neste cartão.' : 'Nada por aqui.'}
              </div>
            ) : (
              <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06] border-t border-black/[0.05] dark:border-white/[0.06]">
                {visibleLoans.map((loan) => (
                  <li key={loan.id} className="flex flex-col sm:flex-row sm:items-center gap-3 px-5 py-3.5 hover:bg-black/[0.02] dark:hover:bg-white/[0.02]">
                    <button
                      type="button"
                      onClick={() => setOpenLoanId(loan.id)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-400"
                      title="Abrir empréstimo"
                    >
                      <span className="h-9 w-9 shrink-0 rounded-full bg-stone-100 dark:bg-white/[0.06] text-stone-700 dark:text-stone-200 flex items-center justify-center text-sm font-bold">
                        {loan.borrowerName.charAt(0).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm text-stone-900 dark:text-stone-100 truncate">
                          <span className="font-semibold">{loan.borrowerName}</span>
                          <span className="text-stone-500 dark:text-stone-400"> · {loan.description}</span>
                        </p>
                        <p className="text-xs text-stone-500 dark:text-stone-400">
                          {formatDateDisplay(loan.loanDate)} · {formatCurrency(loan.amount)}
                          {loan.installments > 1 && ` em ${loan.installments}x · ${loan.installmentsPassed} de ${loan.installments} parcelas já passaram`}
                        </p>
                      </div>
                      <svg className="ml-auto h-4 w-4 shrink-0 text-stone-300 dark:text-stone-600 hidden sm:block" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
                    </button>
                    <div className="flex items-center gap-3 sm:justify-end">
                      {loan.status === 'paid' ? (
                        <span className="chip bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">Quitado</span>
                      ) : (
                        <div className="text-right">
                          <p className="text-sm font-semibold tabular-nums text-amber-600 dark:text-amber-400">falta {formatCurrency(loan.remainingAmount)}</p>
                          {Number(loan.paidAmount) > 0 && <p className="text-xs tabular-nums text-stone-500 dark:text-stone-400">já pagou {formatCurrency(loan.paidAmount)}</p>}
                        </div>
                      )}
                      {loan.status !== 'paid' && (
                        <Button size="sm" variant="secondary" onClick={() => { setSelectedLoan(loan); setFormError(null); setLoanPaymentModalOpen(true) }}>
                          Recebi
                        </Button>
                      )}
                      <button
                        type="button"
                        onClick={() => { setLoanToDelete(loan); setDeleteLoanModalOpen(true) }}
                        className="h-8 w-8 rounded-lg flex items-center justify-center text-stone-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                        title="Apagar empréstimo"
                        aria-label={`Apagar empréstimo de ${loan.borrowerName}`}
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        )}

        {/* Purchase Modal */}
        <Modal
          isOpen={purchaseModalOpen}
          onClose={() => setPurchaseModalOpen(false)}
          title="Nova Compra"
          footer={
            <>
              <Button variant="secondary" onClick={() => setPurchaseModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" form="purchase-form" loading={submitting}>
                Registrar
              </Button>
            </>
          }
        >
          <form id="purchase-form" onSubmit={handlePurchaseSubmit} className="space-y-4">
            <Input
              id="description"
              name="description"
              label="Descrição"
              placeholder="Ex: Mercado, Restaurante..."
              required
            />

            <Select
              id="purchase-category"
              name="category"
              label="Categoria"
              defaultValue="Outros"
              options={SPENDING_CATEGORIES.map(category => ({ value: category, label: category }))}
            />

            <Input
              id="amountTotal"
              name="amountTotal"
              type="number"
              step="0.01"
              min="0.01"
              label="Valor Total"
              placeholder="0.00"
              required
            />

            <Input
              id="purchaseDate"
              name="purchaseDate"
              type="date"
              label="Data da Compra"
              defaultValue={new Date().toISOString().split('T')[0]}
              required
            />

            <div>
              <label htmlFor="installments" className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1.5">
                Parcelas
              </label>
              <select
                id="installments"
                name="installments"
                defaultValue={1}
                className="field"
                required
              >
                {Array.from({ length: 24 }, (_, i) => (
                  <option key={i + 1} value={i + 1}>
                    {i + 1}x
                  </option>
                ))}
              </select>
            </div>

            {formError && (
              <div className="bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 text-sm p-3 rounded-xl">
                {formError}
              </div>
            )}
          </form>
        </Modal>

        {/* Payment Modal */}
        <Modal
          isOpen={paymentModalOpen}
          onClose={() => setPaymentModalOpen(false)}
          title="Registrar Pagamento"
          footer={
            <>
              <Button variant="secondary" onClick={() => setPaymentModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" form="payment-form" loading={submitting}>
                Registrar
              </Button>
            </>
          }
        >
          <form id="payment-form" onSubmit={handlePaymentSubmit} className="space-y-4">
            <div className="bg-stone-50 dark:bg-neutral-900 p-3 rounded-lg mb-4">
              <p className="text-sm text-stone-500">Valor em aberto</p>
              <p className="text-xl font-bold text-stone-800 dark:text-stone-100">{formatCurrency(summary?.openTotal || '0')}</p>
            </div>

            <Input
              id="amount"
              name="amount"
              type="number"
              step="0.01"
              min="0.01"
              max={summary?.openTotal || '0'}
              label="Valor do Pagamento"
              placeholder="0.00"
              defaultValue={summary?.openTotal || ''}
              required
            />

            <Input
              id="paymentDate"
              name="paymentDate"
              type="date"
              label="Data do Pagamento"
              defaultValue={new Date().toISOString().split('T')[0]}
              required
            />

            <div>
              <label htmlFor="method" className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1.5">
                Método
              </label>
              <select
                id="method"
                name="method"
                defaultValue="pix"
                className="field"
              >
                <option value="pix">PIX</option>
                <option value="boleto">Boleto</option>
                <option value="debito">Débito em Conta</option>
                <option value="other">Outro</option>
              </select>
            </div>

            <Input
              id="note"
              name="note"
              label="Observação"
              placeholder="Opcional"
            />

            {formError && (
              <div className="bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 text-sm p-3 rounded-xl">
                {formError}
              </div>
            )}
          </form>
        </Modal>

        {/* Delete Card Confirmation Modal */}
        <ConfirmModal
          isOpen={deleteCardModalOpen}
          onClose={() => setDeleteCardModalOpen(false)}
          onConfirm={async () => {
            setDeleting(true)
            try {
              await deleteCard(card.id)
              router.push('/cards')
            } catch (error) {
              setActionError(error instanceof Error ? error.message : 'Erro ao excluir cartão')
              setDeleting(false)
              setDeleteCardModalOpen(false)
            }
          }}
          title="Excluir Cartão"
          message={`Tem certeza que deseja excluir o cartão "${card.name}"?\n\nIsso irá apagar PERMANENTEMENTE:\n• Todas as compras\n• Todas as parcelas\n• Todos os pagamentos\n\nEssa ação NÃO pode ser desfeita!`}
          confirmText="Excluir Cartão"
          variant="danger"
          loading={deleting}
        />

        {/* Delete Purchase Confirmation Modal */}
        <ConfirmModal
          isOpen={deletePurchaseModalOpen}
          onClose={() => {
            setDeletePurchaseModalOpen(false)
            setPurchaseToDelete(null)
          }}
          onConfirm={async () => {
            if (!purchaseToDelete) return
            setDeleting(true)
            try {
              await deletePurchase(purchaseToDelete.purchaseId)
              setDeletePurchaseModalOpen(false)
              setPurchaseToDelete(null)
              loadData()
            } catch (error) {
              setActionError(error instanceof Error ? error.message : 'Erro ao excluir')
            } finally {
              setDeleting(false)
            }
          }}
          title="Excluir Compra"
          message={purchaseToDelete 
            ? `Excluir a compra "${purchaseToDelete.description}"?\n\nIsso irá apagar todas as ${purchaseToDelete.totalInstallments} parcela(s) desta compra.${purchaseToDelete.description.startsWith('[Empréstimo]') ? '\n\nÉ um empréstimo: ele também sai da lista de empréstimos e de Cobranças.' : ''}`
            : ''
          }
          confirmText="Excluir Compra"
          variant="danger"
          loading={deleting}
        />

        <Modal
          isOpen={!!editingPurchase}
          onClose={() => setEditingPurchase(null)}
          title="Editar compra"
          footer={
            <>
              <Button variant="secondary" onClick={() => setEditingPurchase(null)}>Cancelar</Button>
              <Button type="submit" form="edit-purchase-form" loading={submitting}>Salvar</Button>
            </>
          }
        >
          <form
            id="edit-purchase-form"
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault()
              if (!editingPurchase) return
              setSubmitting(true)
              setFormError(null)
              try {
                const form = new FormData(e.currentTarget)
                await updatePurchaseDetails(editingPurchase.purchaseId, {
                  description: String(form.get('description') || ''),
                  category: String(form.get('category') || 'Outros'),
                  ...(editingLoan ? { personName: String(form.get('personName') || '') } : {}),
                })
                setEditingPurchase(null)
                loadData()
              } catch (error) {
                setFormError(error instanceof Error ? error.message : 'Erro ao salvar')
              } finally {
                setSubmitting(false)
              }
            }}
          >
            {editingLoan && (
              <Input
                id="edit-person"
                name="personName"
                label="Pessoa"
                defaultValue={editingLoan.personName}
                required
                hint="O empréstimo dessa pessoa muda junto."
              />
            )}
            <Input
              id="edit-description"
              name="description"
              label={editingLoan ? 'O que foi comprado' : 'Descrição'}
              defaultValue={editingLoan ? editingLoan.detail : editingPurchase?.description || ''}
              required
            />
            <Select
              id="edit-category"
              name="category"
              label="Categoria"
              defaultValue={editingPurchase?.category || 'Outros'}
              options={categoryOptions(editingPurchase?.category)}
            />
            <p className="text-xs text-stone-500 dark:text-stone-400">Vale para todas as parcelas desta compra.</p>
            {formError && <p className="text-sm text-rose-600 dark:text-rose-400">{formError}</p>}
          </form>
        </Modal>

        <ConfirmModal
          isOpen={!!paymentToDelete}
          onClose={() => setPaymentToDelete(null)}
          onConfirm={async () => {
            if (!paymentToDelete) return
            setDeleting(true)
            try {
              await deletePayment(paymentToDelete.id)
              setPaymentToDelete(null)
              loadData()
            } catch (error) {
              setActionError(error instanceof Error ? error.message : 'Erro ao estornar pagamento')
            } finally {
              setDeleting(false)
            }
          }}
          title="Estornar pagamento"
          message={paymentToDelete ? `Estornar o pagamento de ${formatCurrency(paymentToDelete.amount)}? As parcelas voltam a ficar em aberto na parte que esse pagamento cobria.` : ''}
          confirmText="Estornar"
          variant="danger"
          loading={deleting}
        />

        {/* Loan Modal */}
        <Modal
          isOpen={loanModalOpen}
          onClose={() => {
            setLoanModalOpen(false)
            setSelectedBorrower('')
          }}
          title={selectedBorrower ? `Novo empréstimo para ${selectedBorrower}` : 'Novo empréstimo'}
          footer={
            <>
              <Button variant="secondary" onClick={() => {
                setLoanModalOpen(false)
                setSelectedBorrower('')
              }}>
                Cancelar
              </Button>
              <Button type="submit" form="loan-form" loading={submitting}>
                Registrar
              </Button>
            </>
          }
        >
          <form id="loan-form" onSubmit={handleLoanSubmit} className="space-y-4">
            {/* Select existing borrower or add new */}
            {borrowerNames.length > 0 && (
              <div>
                <label className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1.5">
                  Pessoa
                </label>
                <select
                  value={selectedBorrower}
                  onChange={(e) => setSelectedBorrower(e.target.value)}
                  className="field"
                >
                  <option value="">+ Nova pessoa</option>
                  {borrowerNames.map(name => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
              </div>
            )}

            {/* Show input for new person only if no existing selected */}
            {(borrowerNames.length === 0 || selectedBorrower === '') && (
              <Input
                id="borrowerName"
                name="borrowerName"
                label={borrowerNames.length > 0 ? "Nome da Nova Pessoa" : "Nome da Pessoa"}
                placeholder="Quem está pegando emprestado"
                required={selectedBorrower === ''}
              />
            )}

            {/* Hidden input for selected borrower */}
            {selectedBorrower && (
              <input type="hidden" name="borrowerName" value={selectedBorrower} />
            )}

            <Input
              id="description"
              name="description"
              label="Descrição"
              placeholder="Ex: Compra de celular, Emergência..."
              required
            />

            <Input
              id="amount"
              name="amount"
              type="number"
              step="0.01"
              min="0.01"
              label="Valor"
              placeholder="0.00"
              required
            />

            <Input
              id="loanDate"
              name="loanDate"
              type="date"
              label="Data do Empréstimo"
              defaultValue={new Date().toISOString().split('T')[0]}
              required
            />

            <div>
              <label htmlFor="installments" className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1.5">
                Parcelas
              </label>
              <select
                id="installments"
                name="installments"
                defaultValue={1}
                className="field"
                required
              >
                {Array.from({ length: 24 }, (_, i) => (
                  <option key={i + 1} value={i + 1}>
                    {i + 1}x {i === 0 ? '(à vista)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="p-3 bg-blue-50 dark:bg-blue-900/20 rounded-lg text-sm text-blue-700 dark:text-blue-300">
              O valor entra na fatura deste cartão, dividido nas parcelas escolhidas, e aparece em Cobranças para essa pessoa.
            </div>

            {formError && (
              <div className="bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 text-sm p-3 rounded-xl">
                {formError}
              </div>
            )}
          </form>
        </Modal>

        <LoanDetailModal
          loanId={openLoanId}
          onClose={() => setOpenLoanId(null)}
          onChanged={() => loadData()}
          onPay={(loan) => { setOpenLoanId(null); setSelectedLoan(loan); setFormError(null); setLoanPaymentModalOpen(true) }}
          onDelete={(loan) => { setOpenLoanId(null); setLoanToDelete(loan); setDeleteLoanModalOpen(true) }}
        />

        {/* Loan Payment Modal */}
        <Modal
          isOpen={loanPaymentModalOpen}
          onClose={() => {
            setLoanPaymentModalOpen(false)
            setSelectedLoan(null)
          }}
          title="Recebi um pagamento"
          footer={
            <>
              <Button variant="secondary" onClick={() => {
                setLoanPaymentModalOpen(false)
                setSelectedLoan(null)
              }}>
                Cancelar
              </Button>
              <Button type="submit" form="loan-payment-form" loading={submitting}>
                Registrar
              </Button>
            </>
          }
        >
          <form id="loan-payment-form" onSubmit={handleLoanPaymentSubmit} className="space-y-4">
            {selectedLoan && (
              <div className="bg-stone-50 dark:bg-neutral-900 p-3 rounded-lg mb-4">
                <p className="text-sm text-stone-500">Empréstimo para <strong>{selectedLoan.borrowerName}</strong></p>
                <p className="text-sm text-stone-500 mt-1">{selectedLoan.description}</p>
                <div className="flex justify-between mt-2">
                  <span className="text-sm">Falta pagar:</span>
                  <span className="font-bold text-amber-600 dark:text-amber-400">{formatCurrency(selectedLoan.remainingAmount)}</span>
                </div>
              </div>
            )}

            <Input
              id="amount"
              name="amount"
              type="number"
              step="0.01"
              min="0.01"
              label="Quanto recebeu (já vem com tudo o que falta)"
              placeholder="0.00"
              defaultValue={selectedLoan?.remainingAmount || ''}
              required
            />

            {formError && (
              <div className="bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 text-sm p-3 rounded-xl">
                {formError}
              </div>
            )}
          </form>
        </Modal>

        {/* Delete Loan Confirmation Modal */}
        <ConfirmModal
          isOpen={deleteLoanModalOpen}
          onClose={() => {
            setDeleteLoanModalOpen(false)
            setLoanToDelete(null)
          }}
          onConfirm={async () => {
            if (!loanToDelete) return
            setDeleting(true)
            try {
              await deleteLoan(loanToDelete.id)
              setDeleteLoanModalOpen(false)
              setLoanToDelete(null)
              loadData()
            } catch (error) {
              setActionError(error instanceof Error ? error.message : 'Erro ao excluir')
            } finally {
              setDeleting(false)
            }
          }}
          title="Apagar empréstimo"
          message={loanToDelete
            ? `Apagar o empréstimo de ${loanToDelete.borrowerName} (${loanToDelete.description}, ${formatCurrency(loanToDelete.amount)})?\n\nAs parcelas dele também saem da fatura do cartão. Use só se foi lançado errado: se a pessoa terminou de pagar, ele já fica como Quitado.`
            : ''
          }
          confirmText="Apagar"
          variant="danger"
          loading={deleting}
        />
      </main>
    </div>
  )
}
