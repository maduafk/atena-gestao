import Link from 'next/link'

export default function NotFound() {
  return (
    <main className="min-h-screen flex items-center justify-center px-4">
      <div className="w-full max-w-md text-center animate-fade-in">
        <img src="/brand/logo-coins.png" alt="Cash.exe" width={900} height={458} className="mx-auto w-64 h-auto dark:hidden" />
        <img src="/brand/logo-coins-white.png" alt="Cash.exe" width={900} height={458} className="mx-auto w-64 h-auto hidden dark:block" />
        <p className="mt-8 font-mono text-[11px] uppercase tracking-[0.14em] text-stone-500 dark:text-stone-400">erro 404 · arquivo não encontrado</p>
        <h1 className="mt-2 font-display text-2xl font-semibold tracking-[-0.02em] text-ink dark:text-stone-50">Essa página não existe</h1>
        <p className="mt-2 text-sm text-stone-500 dark:text-stone-400">O endereço pode ter mudado. Seu dinheiro continua no lugar.</p>
        <Link
          href="/"
          className="mt-6 inline-flex h-10 items-center justify-center rounded-xl bg-primary-400 px-5 text-sm font-semibold text-ink hover:bg-[#8de067] shadow-[inset_0_1px_0_rgb(255_255_255/0.45),0_1px_2px_rgb(20_20_20/0.12)]"
        >
          Voltar para o início
        </Link>
      </div>
    </main>
  )
}
