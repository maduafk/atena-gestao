import { ButtonHTMLAttributes, forwardRef } from 'react'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost'
  size?: 'sm' | 'md' | 'lg'
  loading?: boolean
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className = '', variant = 'primary', size = 'md', loading, children, disabled, type = 'button', ...props }, ref) => {
    const baseStyles = 'inline-flex items-center justify-center gap-1.5 font-semibold rounded-xl select-none focus:outline-none focus-visible:ring-4 focus-visible:ring-primary-400/40 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 whitespace-nowrap'

    const variants = {
      // Verde da marca com um brilho leve em cima, como um botão físico
      primary: 'bg-primary-400 text-ink hover:bg-[#8de067] shadow-[inset_0_1px_0_rgb(255_255_255/0.45),inset_0_-1px_0_rgb(20_20_20/0.12),0_1px_2px_rgb(20_20_20/0.12),0_4px_14px_-6px_rgb(94_194_58/0.7)]',
      secondary: 'bg-white text-ink border border-black/[0.1] shadow-[0_1px_2px_rgb(20_20_20/0.05)] hover:bg-stone-50 hover:border-black/[0.16] dark:bg-white/[0.04] dark:text-stone-100 dark:border-white/[0.1] dark:hover:bg-white/[0.08]',
      danger: 'bg-rose-600 text-white hover:bg-rose-500 shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_1px_2px_rgb(20_20_20/0.15)]',
      ghost: 'bg-transparent text-stone-600 dark:text-stone-300 hover:bg-black/[0.05] hover:text-ink dark:hover:bg-white/[0.07] dark:hover:text-white',
    }

    const sizes = {
      sm: 'h-8 px-3 text-[13px]',
      md: 'h-10 px-4 text-sm',
      lg: 'h-12 px-6 text-base',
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
