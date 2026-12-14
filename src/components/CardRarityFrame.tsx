import type { ElementType, Rarity } from '../game/types'
import { ElementIcon } from './ElementIcon'
import './CardRarityFrame.css'

/** The printed element sits on the upper centre of the frame, not in the stats row. */
type Props = {
  rarity: Rarity
  element?: ElementType
  variant?: 'standard' | 'amulet'
}

export function CardRarityFrame({ rarity, element, variant = 'standard' }: Props) {
  const directory = variant === 'amulet' ? 'card-frames/amulet' : 'card-frames'
  return <>
    <img className="card-rarity-frame"
      src={`${import.meta.env.BASE_URL}${directory}/${rarity}.png`}
      alt="" aria-hidden="true" draggable={false} decoding="async" />
    {element && <span className="card-frame-element"><ElementIcon element={element} /></span>}
  </>
}
