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
    <div className={`panel overflow-hidden ${className}`}>
      {accentColor && <div className="h-1.5 border-b-2 border-ink dark:border-neutral-700" style={{ backgroundColor: accentColor }} />}
      {(title || subtitle || action) && (
        <div className="flex items-start sm:items-center justify-between gap-3 px-5 pt-4 pb-3">
          <div className="min-w-0">
            {title && <h3 className="font-display text-[1.05rem] font-semibold text-ink dark:text-stone-100">{title}</h3>}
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
      <p className="eyebrow mb-1">{label}</p>
      <p className={`figure text-xl sm:text-2xl ${variants[variant]}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">{hint}</p>}
    </div>
  )
}

export function EmptyState({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="text-center py-10 px-4">
      <div className="mx-auto mb-3 h-12 w-12 rounded-2xl border-2 border-ink dark:border-neutral-600 bg-primary-400 shadow-soft flex items-center justify-center">
        <svg className="h-6 w-6 text-ink" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M20 13V7a2 2 0 00-2-2H6a2 2 0 00-2 2v6m16 0v4a2 2 0 01-2 2H6a2 2 0 01-2-2v-4m16 0h-4l-2 2h-4l-2-2H4" />
        </svg>
      </div>
      <p className="font-display font-semibold text-ink dark:text-stone-100">{title}</p>
      {text && <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}
