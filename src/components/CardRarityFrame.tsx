import { useState } from 'react'
import type { ElementType, Rarity } from '../game/types'
import { ElementIcon } from './ElementIcon'
import { CARD_THUMB_EAGER_SIZES, CARD_THUMB_SIZES, getCardThumbnailSrcSet } from '../data/cardThumbnail'
import './CardRarityFrame.css'

/** The printed element sits on the upper centre of the frame, not in the stats row. */
type Props = {
  rarity: Rarity
  element?: ElementType
  variant?: 'standard' | 'amulet'
  fullSize?: boolean
  priority?: boolean
}

export function CardRarityFrame({ rarity, element, variant = 'standard', fullSize = false, priority = false }: Props) {
  const directory = variant === 'amulet' ? 'card-frames/amulet' : 'card-frames'
  const path = `/${directory}/${rarity}.png`
  const [failedThumbnail, setFailedThumbnail] = useState<string | null>(null)
  const useThumbnail = import.meta.env.PROD && !fullSize && failedThumbnail !== path
  return <>
    <img className="card-rarity-frame"
      src={`${import.meta.env.BASE_URL}${path.slice(1)}`}
      srcSet={useThumbnail ? getCardThumbnailSrcSet(path) : undefined}
      sizes={useThumbnail ? (priority ? CARD_THUMB_EAGER_SIZES : CARD_THUMB_SIZES) : undefined}
      loading={priority ? 'eager' : useThumbnail ? 'lazy' : undefined}
      onError={useThumbnail ? () => setFailedThumbnail(path) : undefined}
      alt="" aria-hidden="true" draggable={false} decoding="async" />
    {element && <span className="card-frame-element"><ElementIcon element={element} /></span>}
  </>
}
