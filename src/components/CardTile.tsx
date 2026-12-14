import type { Card } from '../game/types'
import { CardFace } from './CardFace'
import './CardTile.css'

/** A complete card with its printed name outside the artwork. */
export function CardTile({ card }: { card: Card }) {
  return <span className="card-tile">
    <CardFace card={card} />
    <span className="card-tile-caption" aria-hidden="true">{card.name}</span>
  </span>
}
