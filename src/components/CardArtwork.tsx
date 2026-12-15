import { useState } from 'react'
import { getCardArtwork } from '../data/cardArtwork'
import { CARD_THUMB_EAGER_SIZES, CARD_THUMB_SIZES, getCardThumbnailSrcSet } from '../data/cardThumbnail'
import './CardArtwork.css'

type Props = {
  cardId: string
  name: string
  className?: string
  priority?: boolean
  fullSize?: boolean
}

/**
 * Only cards explicitly registered in cardArtwork.ts request an image.
 * If an asset is missing or broken, text-only card UI remains usable.
 */
export function CardArtwork({ cardId, name, className = '', priority = false, fullSize = false }: Props) {
  const src = getCardArtwork(cardId)
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const [failedThumbnail, setFailedThumbnail] = useState<string | null>(null)
  if (!src || failedSrc === src) return null
  const useThumbnail = import.meta.env.PROD && !fullSize && failedThumbnail !== src
  return <img
    className={['card-artwork', className].filter(Boolean).join(' ')}
    src={src}
    srcSet={useThumbnail ? getCardThumbnailSrcSet(src) : undefined}
    sizes={useThumbnail ? (priority ? CARD_THUMB_EAGER_SIZES : CARD_THUMB_SIZES) : undefined}
    alt={name + 'のカードイラスト'}
    draggable={false}
    loading={priority ? "eager" : "lazy"}
    decoding="async"
    onError={() => useThumbnail ? setFailedThumbnail(src) : setFailedSrc(src)}
  />
}
