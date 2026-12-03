import { ButtonHTMLAttributes, forwardRef } from 'react'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost'
  size?: 'sm' | 'md' | 'lg'
  loading?: boolean
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className = '', variant = 'primary', size = 'md', loading, children, disabled, type = 'button', ...props }, ref) => {
    const baseStyles = 'inline-flex items-center justify-center gap-1.5 font-semibold rounded-xl focus:outline-none focus-visible:ring-4 focus-visible:ring-primary-400/50 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap'
    // Botões com contorno e sombra dura: ao clicar, afundam.
    const raised = 'border-2 border-ink dark:border-neutral-950 shadow-soft hover:-translate-x-px hover:-translate-y-px active:translate-x-[2px] active:translate-y-[2px] active:shadow-press disabled:hover:translate-x-0 disabled:hover:translate-y-0'

    const variants = {
      primary: `bg-primary-400 text-ink hover:bg-primary-300 ${raised}`,
      secondary: `bg-white dark:bg-neutral-800 text-ink dark:text-stone-100 hover:bg-stone-50 dark:hover:bg-neutral-700 ${raised}`,
      danger: `bg-rose-500 text-white hover:bg-rose-600 ${raised}`,
      ghost: 'bg-transparent text-stone-700 dark:text-stone-300 hover:bg-ink/5 dark:hover:bg-white/10 border-2 border-transparent',
    }

    const sizes = {
      sm: 'px-3 py-1.5 text-sm',
      md: 'px-4 py-2.5 text-sm',
      lg: 'px-6 py-3 text-base',
    }

    return (
      <button
        ref={ref}
        type={type}
        className={`${baseStyles} ${variants[variant]} ${sizes[size]} ${className}`}
        disabled={disabled || loading}
        {...props}
      >
        {loading && (
          <svg className="animate-spin h-4 w-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
          </svg>
        )}
        {children}
      </button>
    )
  }
)

Button.displayName = 'Button'

export default Button
