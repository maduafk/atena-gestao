'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { login, verifyLoginCode, resendLoginCode } from '@/lib/actions/auth'
import Button from '@/components/ui/Button'
import Input from '@/components/ui/Input'

type Step = 'credentials' | 'code'

export default function LoginPage() {
  const router = useRouter()
  const [step, setStep] = useState<Step>('credentials')
  const [userId, setUserId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [code, setCode] = useState('')

  const handleCredentialsSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setError(null)
    setLoading(true)

    try {
      const formData = new FormData(e.currentTarget)
      const result = await login(formData)

      if (result.success) {
        if (result.requiresCode && result.userId) {
          // Login com verificação por email
          setUserId(result.userId)
          setStep('code')
          setSuccess('Código enviado para seu email!')
        } else {
          // Login direto (sem verificação por email)
          if (result.mustChangePassword) {
            router.push('/change-password')
          } else {
            router.push('/')
          }
          router.refresh()
        }
      } else {
        setError(result.error || 'Erro ao fazer login')
      }
    } catch {
      setError('Erro ao fazer login')
    } finally {
      setLoading(false)
    }
  }

  const handleCodeSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!userId || code.length !== 6) return
    
    setError(null)
    setLoading(true)

    try {
      const result = await verifyLoginCode(userId, code)

      if (result.success) {
        if (result.mustChangePassword) {
          router.push('/change-password')
        } else {
          router.push('/')
        }
        router.refresh()
      } else {
        setError(result.error || 'Código inválido')
      }
    } catch {
      setError('Erro ao verificar código')
    } finally {
      setLoading(false)
    }
  }

  const handleResendCode = async () => {
    if (!userId) return
    
    setError(null)
    setSuccess(null)
    setLoading(true)

    try {
      const result = await resendLoginCode(userId)
      
      if (result.success) {
        setSuccess('Novo código enviado!')
        setCode('')
      } else {
        setError(result.error || 'Erro ao reenviar código')
      }
    } catch {
      setError('Erro ao reenviar código')
    } finally {
      setLoading(false)
    }
  }

  const handleBackToCredentials = () => {
    setStep('credentials')
    setUserId(null)
    setCode('')
    setError(null)
    setSuccess(null)
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-8 sm:py-12">
      <div className="w-full max-w-[60rem] animate-fade-in">
        <div className="grid lg:grid-cols-[1.1fr_1fr] overflow-hidden rounded-[1.75rem] bg-white dark:bg-[#131512] border border-black/[0.06] dark:border-white/[0.07] shadow-soft-lg">
          {/* Marca: a logo com o mesmo cinza do fundo dela, sem emenda */}
          <div className="relative flex flex-col items-center justify-center bg-[#ebebeb] px-6 pt-8 pb-6 lg:p-12">
            <h1 className="sr-only">Cash.exe</h1>
            <img src="/brand/logo-login.png" alt="Cash.exe" width={900} height={628} className="w-full max-w-[17rem] sm:max-w-[20rem] lg:max-w-[26rem] h-auto" />
            <p className="mt-2 lg:mt-6 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-stone-500">executando sua vida financeira</p>
            <ul className="hidden lg:grid mt-10 w-full max-w-sm gap-2.5 text-sm text-stone-600">
              {['Faturas, débito e receitas num lugar só', 'Importa o extrato e a fatura do banco', 'Cobra quem usou seu cartão, por semana ou mês'].map(text => (
                <li key={text} className="flex items-center gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-ink text-primary-400" aria-hidden="true">
                    <svg className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" /></svg>
                  </span>
                  {text}
                </li>
              ))}
            </ul>
          </div>

          <div className="p-6 sm:p-10 lg:p-12 flex flex-col justify-center">
            <div className="mb-7">
              <p className="font-display text-[1.75rem] font-semibold tracking-[-0.03em] text-ink dark:text-stone-50">
                {step === 'credentials' ? 'Entrar' : 'Confirme que é você'}
              </p>
              <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
                {step === 'credentials' ? 'Bem-vindo de volta. Use seu email e senha.' : 'Mandamos um código de 6 dígitos para o seu email.'}
              </p>
            </div>

          {step === 'credentials' ? (
            /* Etapa 1: Email e Senha */
            <form onSubmit={handleCredentialsSubmit} className="space-y-5">
              <Input
                id="email"
                name="email"
                type="email"
                label="Email"
                placeholder="Digite seu email"
                required
                autoComplete="email"
              />

              <Input
                id="password"
                name="password"
                type="password"
                label="Senha"
                placeholder="Digite sua senha"
                required
                autoComplete="current-password"
              />

              {error && (
                <div className="bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-sm p-3 rounded-xl ring-1 ring-inset ring-rose-500/20">
                  {error}
                </div>
              )}

              <Button type="submit" size="lg" className="w-full" loading={loading}>
                Continuar
              </Button>
            </form>
          ) : (
            /* Etapa 2: Código de Verificação */
            <form onSubmit={handleCodeSubmit} className="space-y-5">
              <div>
                <label htmlFor="code" className="block text-sm font-medium text-stone-700 dark:text-stone-300 mb-2">
                  Código de verificação
                </label>
                <input
                  id="code"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  className="field !py-3.5 text-center !text-2xl font-mono tracking-[0.5em]"
                  placeholder="000000"
                  required
                  autoFocus
                />
              </div>

              {success && (
                <div className="bg-primary-50 dark:bg-primary-950/40 text-primary-800 dark:text-primary-300 text-sm p-3 rounded-xl ring-1 ring-inset ring-primary-500/20">
                  {success}
                </div>
              )}

              {error && (
                <div className="bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-sm p-3 rounded-xl ring-1 ring-inset ring-rose-500/20">
                  {error}
                </div>
              )}

              <Button 
                type="submit" 
                className="w-full" 
                loading={loading}
                disabled={code.length !== 6}
              >
                Verificar
              </Button>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={handleBackToCredentials}
                  className="text-sm text-stone-500 dark:text-stone-400 hover:text-gray-700 dark:hover:text-gray-200"
                >
                  ← Voltar
                </button>
                <button
                  type="button"
                  onClick={handleResendCode}
                  disabled={loading}
                  className="text-sm text-primary-600 dark:text-primary-400 hover:text-primary-700 dark:hover:text-primary-300"
                >
                  Reenviar código
                </button>
              </div>
            </form>
          )}
          </div>
        </div>
      </div>
    </div>
  )
}
