import { redirect } from 'next/navigation'

// As receitas agora ficam dentro de Conta, junto com os gastos no débito.
export default async function Page({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const params = await searchParams
  const month = params.month && /^\d{4}-\d{2}$/.test(params.month) ? `&month=${params.month}` : ''
  redirect(`/account?tab=entradas${month}`)
}
