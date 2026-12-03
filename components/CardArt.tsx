import { cardDesign } from '@/lib/card-designs'

/** O cartão desenhado: a imagem do modelo escolhido ou, nos cartões antigos, a cor. */
export default function CardArt({ design, color, name, className = '' }: { design?: number | null; color?: string; name?: string; className?: string }) {
  const art = cardDesign(design)
  if (art) {
    return (
      <img
        src={art.src}
        alt={name ? `Cartão ${name}` : art.label}
        width={1050}
        height={600}
        loading="lazy"
        className={`block w-full aspect-[1050/600] object-cover rounded-2xl shadow-soft ring-1 ring-black/[0.06] dark:ring-white/[0.08] ${className}`}
      />
    )
  }
  return (
    <div
      className={`relative w-full aspect-[1050/600] overflow-hidden rounded-2xl shadow-soft ring-1 ring-black/[0.06] dark:ring-white/[0.08] ${className}`}
      style={{ backgroundColor: color || '#1a1a1a' }}
      role="img"
      aria-label={name ? `Cartão ${name}` : 'Cartão'}
    >
      <div className="absolute inset-0 bg-gradient-to-br from-white/10 to-transparent" />
      <div className="absolute left-[6%] top-[38%] w-[11%] aspect-[10/7] rounded bg-gradient-to-br from-amber-300 to-amber-500 shadow-sm" />
      {name && <p className="absolute left-[6%] bottom-[10%] font-display text-lg font-semibold text-white drop-shadow">{name}</p>}
    </div>
  )
}
