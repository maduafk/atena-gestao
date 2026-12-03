// Modelos de cartão desenhados para o Cash.exe. Cada modelo só pode estar em um cartão,
// então dá para ter no máximo um cartão por modelo.
export interface CardDesign {
  id: number
  label: string
  color: string // cor de fundo da imagem, usada nas bolinhas e tabelas
  src: string
}

export const CARD_DESIGNS: CardDesign[] = [
  { id: 1, label: 'Gato coroado', color: '#8c52ff', src: '/card-designs/1.webp' },
  { id: 2, label: 'Gato acenando', color: '#38b6ff', src: '/card-designs/2.webp' },
  { id: 3, label: 'Gato do dinheiro', color: '#1a1a1a', src: '/card-designs/3.webp' },
  { id: 4, label: 'Nota voadora', color: '#a6a6a6', src: '/card-designs/4.webp' },
  { id: 5, label: 'Gato rico', color: '#ff751f', src: '/card-designs/5.webp' },
  { id: 6, label: 'Gato assustado', color: '#7ed957', src: '/card-designs/6.webp' },
  { id: 7, label: 'Gato feliz', color: '#ff3131', src: '/card-designs/7.webp' },
]

export const MAX_CARDS = CARD_DESIGNS.length

export function cardDesign(id: number | null | undefined): CardDesign | undefined {
  return CARD_DESIGNS.find(design => design.id === id)
}
