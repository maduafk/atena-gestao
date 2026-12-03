import { redirect } from 'next/navigation'

// O débito agora fica dentro de Conta, junto com as receitas.
export default async function Page({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const params = await searchParams
  const month = params.month && /^\d{4}-\d{2}$/.test(params.month) ? `&month=${params.month}` : ''
  redirect(`/account?tab=saidas${month}`)
}
