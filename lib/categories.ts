// As sete primeiras já existem nos lançamentos salvos; os nomes não mudam.
export const SPENDING_CATEGORIES = [
  'Alimentação',
  'Mercado',
  'Restaurantes e delivery',
  'Transporte',
  'Combustível',
  'Moradia',
  'Contas e serviços',
  'Saúde',
  'Farmácia',
  'Educação',
  'Lazer',
  'Assinaturas',
  'Compras',
  'Vestuário',
  'Beleza e cuidados',
  'Casa',
  'Pets',
  'Viagem',
  'Presentes',
  'Família',
  'Impostos e taxas',
  'Investimentos',
  'Outros',
] as const

export const INCOME_CATEGORIES = [
  'Salário',
  'Freelance',
  'Reembolso',
  'Vendas',
  'Rendimentos',
  'Pix recebido',
  'Outros',
] as const

export type SpendingCategory = (typeof SPENDING_CATEGORIES)[number]

// Cores fixas por categoria para os gráficos ficarem iguais em todas as telas.
const CATEGORY_COLORS: Record<string, string> = {
  'Alimentação': '#f97316',
  'Mercado': '#84cc16',
  'Restaurantes e delivery': '#ef4444',
  'Transporte': '#3b82f6',
  'Combustível': '#0ea5e9',
  'Moradia': '#8b5cf6',
  'Contas e serviços': '#6366f1',
  'Saúde': '#14b8a6',
  'Farmácia': '#10b981',
  'Educação': '#a855f7',
  'Lazer': '#ec4899',
  'Assinaturas': '#d946ef',
  'Compras': '#f59e0b',
  'Vestuário': '#e11d48',
  'Beleza e cuidados': '#f472b6',
  'Casa': '#a16207',
  'Pets': '#ca8a04',
  'Viagem': '#06b6d4',
  'Presentes': '#fb7185',
  'Família': '#22c55e',
  'Impostos e taxas': '#64748b',
  'Investimentos': '#0d9488',
  'Empréstimos': '#78716c',
  'Outros': '#94a3b8',
}

export function categoryColor(category: string): string {
  return CATEGORY_COLORS[category] || '#94a3b8'
}

// Lista para selects: categorias padrão mais qualquer outra que já esteja salva.
export function categoryOptions(current?: string | null) {
  const list: string[] = [...SPENDING_CATEGORIES]
  if (current && !list.includes(current)) list.unshift(current)
  return list.map(category => ({ value: category, label: category }))
}
