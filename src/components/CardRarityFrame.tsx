import type { Rarity } from '../game/types'
import './CardRarityFrame.css'

/** Decorative overlay for face-up cards only. The card's existing UI stays interactive. */
export function CardRarityFrame({ rarity }: { rarity: Rarity }) {
  return <img className="card-rarity-frame"
    src={`${import.meta.env.BASE_URL}card-frames/${rarity}.png`}
    alt="" aria-hidden="true" draggable={false} decoding="async" />
}
