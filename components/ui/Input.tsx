import { InputHTMLAttributes, forwardRef } from 'react'

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
  hint?: string
}

const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className = '', label, error, hint, id, ...props }, ref) => {
    return (
      <div className="w-full">
        {label && (
          <label htmlFor={id} className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-1.5">
            {label}
          </label>
        )}
        <input
          ref={ref}
          id={id}
          className={`field ${error ? 'border-rose-400 focus:border-rose-400 focus:ring-rose-400/20' : ''} ${className}`}
          {...props}
        />
        {hint && !error && <p className="mt-1.5 text-xs text-stone-500 dark:text-stone-400">{hint}</p>}
        {error && <p className="mt-1.5 text-sm text-rose-600 dark:text-rose-400">{error}</p>}
      </div>
    )
  }
)

Input.displayName = 'Input'

export default Input
