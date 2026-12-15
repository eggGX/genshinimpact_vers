import type { Card } from '../game/types'
import { CardArtwork } from './CardArtwork'
import { CardRarityFrame } from './CardRarityFrame'
import './CardPreviewArtwork.css'

/** Full portrait for a face-up preview. Amulets retain their silhouette even
 * in small thumbnails; other cards keep the caller's original framing. */
export function CardPreviewArtwork({ card, framed = false, priority = false }: {
  card: Card
  framed?: boolean
  priority?: boolean
}) {
  if (card.type !== 'amulet') return <>
    <CardArtwork cardId={card.id} name={card.name} priority={priority} />
    {framed && <CardRarityFrame priority={priority} rarity={card.rarity} element={card.element} />}
  </>

  return <span className="amulet-preview-art">
    <span className="amulet-art-mask">
      <CardArtwork cardId={card.id} name={card.name} priority={priority} />
    </span>
    <CardRarityFrame priority={priority} rarity={card.rarity} element={card.element} variant="amulet" />
  </span>
}
