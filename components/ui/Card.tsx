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
      {accentColor && <div className="h-1" style={{ backgroundColor: accentColor }} />}
      {(title || subtitle || action) && (
        <div className="flex items-start sm:items-center justify-between gap-3 px-5 pt-[1.1rem] pb-3">
          <div className="min-w-0">
            {title && <h3 className="font-display text-[1.02rem] font-semibold tracking-[-0.01em] text-ink dark:text-stone-100">{title}</h3>}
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
      {/* Moedinhas da marca (desenho à mão) */}
      <div className="mx-auto mb-3 h-16 w-16" aria-hidden="true">
        <img src="/brand/coins.png" alt="" width={480} height={471} className="h-full w-full object-contain opacity-80 dark:hidden" />
        <img src="/brand/coins-white.png" alt="" width={480} height={471} className="hidden h-full w-full object-contain opacity-70 dark:block" />
      </div>
      <p className="font-display font-semibold text-ink dark:text-stone-100">{title}</p>
      {text && <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}
