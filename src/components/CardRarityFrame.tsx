import type { ElementType, Rarity } from '../game/types'
import { ElementIcon } from './ElementIcon'
import './CardRarityFrame.css'

/** The printed element sits on the upper centre of the frame, not in the stats row. */
export function CardRarityFrame({ rarity, element }: { rarity: Rarity; element?: ElementType }) {
  return <>
    <img className="card-rarity-frame"
      src={`${import.meta.env.BASE_URL}card-frames/${rarity}.png`}
      alt="" aria-hidden="true" draggable={false} decoding="async" />
    {element && <span className="card-frame-element"><ElementIcon element={element} /></span>}
  </>
}
