import { ReactNode } from 'react'

interface CardProps {
  children: ReactNode
  className?: string
  title?: string
  subtitle?: string
  action?: ReactNode
  accentColor?: string
  padding?: boolean
}

export default function Card({ children, className = '', title, subtitle, action, accentColor, padding = true }: CardProps) {
  return (
    <div className={`bg-white dark:bg-neutral-900 rounded-2xl shadow-soft border border-stone-200/70 dark:border-neutral-800 overflow-hidden ${className}`}>
      {accentColor && <div className="h-1" style={{ backgroundColor: accentColor }} />}
      {(title || subtitle || action) && (
        <div className="flex items-start sm:items-center justify-between gap-3 px-5 pt-4 pb-3">
          <div className="min-w-0">
            {title && <h3 className="font-semibold text-stone-900 dark:text-stone-100">{title}</h3>}
            {subtitle && <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">{subtitle}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      <div className={padding ? (title || subtitle || action ? 'px-5 pb-5' : 'p-5') : ''}>{children}</div>
    </div>
  )
}

interface CardStatProps {
  label: string
  value: string
  variant?: 'default' | 'success' | 'warning' | 'danger'
  hint?: string
}

export function CardStat({ label, value, variant = 'default', hint }: CardStatProps) {
  const variants = {
    default: 'text-stone-900 dark:text-stone-50',
    success: 'text-emerald-600 dark:text-emerald-400',
    warning: 'text-amber-600 dark:text-amber-400',
    danger: 'text-rose-600 dark:text-rose-400',
  }

  return (
    <div>
      <p className="text-xs font-medium text-stone-500 dark:text-stone-400 mb-1">{label}</p>
      <p className={`text-xl sm:text-2xl font-semibold tracking-tight tabular-nums ${variants[variant]}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">{hint}</p>}
    </div>
  )
}

export function EmptyState({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="text-center py-10 px-4">
      <div className="mx-auto mb-3 h-10 w-10 rounded-full bg-stone-100 dark:bg-neutral-800 flex items-center justify-center">
        <svg className="h-5 w-5 text-stone-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M20 13V7a2 2 0 00-2-2H6a2 2 0 00-2 2v6m16 0v4a2 2 0 01-2 2H6a2 2 0 01-2-2v-4m16 0h-4l-2 2h-4l-2-2H4" />
        </svg>
      </div>
      <p className="font-medium text-stone-800 dark:text-stone-100">{title}</p>
      {text && <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}
