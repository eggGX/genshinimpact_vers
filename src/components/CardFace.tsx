import { getCardArtwork } from '../data/cardArtwork'
import type { Card } from '../game/types'
import { CardArtwork } from './CardArtwork'
import { CardRarityFrame } from './CardRarityFrame'
import { ElementIcon } from './ElementIcon'
import './CardFace.css'

/** The same face is rendered at the available width in the catalogue and detail. */
export function CardFace({ card, fullSize = false }: { card: Card; fullSize?: boolean }) {
  const isAmulet = card.type === 'amulet'
  return <span className="card-face-size">
    <span className={isAmulet ? 'card-face card-face--amulet' : 'card-face'}>
      <CardRarityFrame fullSize={fullSize} rarity={card.rarity} element={card.element} variant={isAmulet ? 'amulet' : 'standard'} />
      <span className="card-face-cost" title="プレイに必要なPP">{card.cost}</span>
      <span className="card-face-accessible-name">{card.name}</span>
      <span className={isAmulet ? 'card-face-portrait amulet-art-mask' : 'card-face-portrait'}>
        {getCardArtwork(card.id)
          ? <CardArtwork fullSize={fullSize} cardId={card.id} name={card.name} />
          : <span className="card-face-placeholder">
              <ElementIcon element={card.element} />
              <span>イラスト未登録</span>
            </span>}
      </span>
      <span className="card-face-footer">
        {card.type === 'follower'
          ? <span className="card-face-stats">
              <span className="card-face-attack" title="攻撃力">{card.attack ?? 0}</span>
              <span className="card-face-health" title="体力">{card.health ?? 0}</span>
            </span>
          : <span className="card-face-type">{card.type === 'spell' ? 'スペル' : 'アミュレット'}</span>}
      </span>
    </span>
  </span>
}
