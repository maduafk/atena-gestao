'use client'

import { useRouter, useSearchParams, usePathname } from 'next/navigation'
import { formatMonthDisplay } from '@/lib/utils'

interface MonthSelectorProps {
  currentMonth: string // YYYY-MM format
}

export default function MonthSelector({ currentMonth }: MonthSelectorProps) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  // Parse YYYY-MM safely without timezone issues
  const [year, month] = currentMonth.split('-').map(Number)
  const currentDate = new Date(year, month - 1, 1)
  
  const goToMonth = (date: Date) => {
    const y = date.getFullYear()
    const m = String(date.getMonth() + 1).padStart(2, '0')
    const newMonth = `${y}-${m}`
    
    const params = new URLSearchParams(searchParams.toString())
    params.set('month', newMonth)
    router.push(`${pathname}?${params.toString()}`)
  }

  const goToPreviousMonth = () => {
    const prevMonth = new Date(year, month - 2, 1)
    goToMonth(prevMonth)
  }

  const goToNextMonth = () => {
    const nextMonth = new Date(year, month, 1)
    goToMonth(nextMonth)
  }

  const goToCurrentMonth = () => {
    const now = new Date()
    goToMonth(new Date(now.getFullYear(), now.getMonth(), 1))
  }

  return (
    <div className="panel flex items-center justify-between gap-1 p-1">
      <button
        type="button"
        onClick={goToPreviousMonth}
        className="p-2 hover:bg-black/[0.05] dark:hover:bg-white/[0.07] rounded-xl active:scale-95"
        aria-label="Mês anterior"
      >
        <svg className="w-5 h-5 text-ink dark:text-stone-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M15 19l-7-7 7-7" />
        </svg>
      </button>

      <button
        type="button"
        onClick={goToCurrentMonth}
        title="Voltar para o mês atual"
        className="px-3 py-2 font-display text-sm font-semibold first-letter:uppercase text-ink dark:text-stone-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.07] rounded-xl min-w-[150px] flex-1 text-center"
      >
        {formatMonthDisplay(currentDate)}
      </button>

      <button
        type="button"
        onClick={goToNextMonth}
        className="p-2 hover:bg-black/[0.05] dark:hover:bg-white/[0.07] rounded-xl active:scale-95"
        aria-label="Próximo mês"
      >
        <svg className="w-5 h-5 text-ink dark:text-stone-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M9 5l7 7-7 7" />
        </svg>
      </button>
    </div>
  )
}
