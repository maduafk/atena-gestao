'use client'

import { ReactNode, useEffect, useRef } from 'react'

interface ModalProps {
  isOpen: boolean
  onClose: () => void
  title: string
  children: ReactNode
  footer?: ReactNode
  size?: 'md' | 'lg'
}

// No celular abre como painel de baixo pra cima; no computador, centralizado.
export default function Modal({ isOpen, onClose, title, children, footer, size = 'md' }: ModalProps) {
  const overlayRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!isOpen) return
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    document.addEventListener('keydown', handleEscape)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', handleEscape)
      document.body.style.overflow = ''
    }
  }, [isOpen])

  if (!isOpen) return null

  return (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/40 dark:bg-black/60 backdrop-blur-sm animate-fade-in"
      onMouseDown={(e) => {
        if (e.target === overlayRef.current) onClose()
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title || undefined}
    >
      <div className={`bg-white dark:bg-[#151714] w-full ${size === 'lg' ? 'sm:max-w-2xl' : 'sm:max-w-md'} max-h-[92vh] sm:max-h-[88vh] rounded-t-3xl sm:rounded-2xl shadow-soft-lg overflow-hidden flex flex-col animate-sheet-up border border-black/[0.06] dark:border-white/[0.08]`}>
        <div className="sm:hidden mx-auto mt-2.5 h-1 w-10 rounded-full bg-stone-300 dark:bg-neutral-700" />
        <div className="flex items-center justify-between px-5 pt-3 sm:pt-4 pb-3">
          <h2 className="font-display text-lg font-semibold tracking-[-0.01em] text-ink dark:text-stone-100">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 -mr-1.5 rounded-lg text-stone-500 hover:bg-black/[0.05] dark:hover:bg-white/[0.07]"
            aria-label="Fechar"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="px-5 pb-5 overflow-y-auto flex-1">{children}</div>
        {footer && (
          <div className="px-5 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:pb-3.5 border-t border-black/[0.06] dark:border-white/[0.06] bg-stone-50/80 dark:bg-white/[0.02] flex justify-end gap-2">
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}
