import { useEffect, useId, useRef } from 'react'
import { getDeckCard, DECK_SIZE, validateDeck, type DeckDefinition } from '../data/deckRules'
import { CardTile } from './CardTile'
import { ElementIcon } from './ElementIcon'
import './DeckReviewDialog.css'

interface Props {
  name: string
  deck: DeckDefinition
  onClose: () => void
  onEdit?: () => void
  notice?: string
}

/** Read-only confirmation shared by saved decks and the decks used in a match. */
export function DeckReviewDialog({ name, deck, onClose, onEdit, notice }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (!element.open) element.showModal()
    return () => element.close()
  }, [])

  const counts = new Map<string, number>()
  for (const id of deck.cards) counts.set(id, (counts.get(id) ?? 0) + 1)
  const cards = Array.from(counts, ([id, count]) => ({ card: getDeckCard(id), count }))
    .flatMap(entry => entry.card ? [{ card: entry.card, count: entry.count }] : [])
    .sort((a, b) => a.card.cost - b.card.cost || a.card.id.localeCompare(b.card.id))
  const buckets = Array<number>(9).fill(0)
  const types = { follower: 0, spell: 0, amulet: 0 }
  for (const { card, count } of cards) {
    buckets[Math.min(card.cost, 8)] += count
    types[card.type] += count
  }
  const maxBucket = Math.max(1, ...buckets)
  const issues = validateDeck(deck)

  return <dialog ref={dialog} className="deck-review-dialog" aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); onClose() }}>
    <header className="deck-review-header">
      <div><p>デッキ確認</p><h2 id={titleId}>{name}</h2></div>
      <button type="button" data-sfx="back" onClick={onClose}>閉じる</button>
    </header>
    <div className="deck-review-scroll">
      {notice && <p className="deck-review-notice" role="status">{notice}</p>}
      <section className="deck-review-summary" aria-label="デッキの構成">
        <div className="deck-review-summary-head">
          <strong>{deck.cards.length} / {DECK_SIZE}枚</strong>
          <span className={issues.length ? 'deck-review-incomplete' : 'deck-review-ready'}>
            {issues.length ? '未完成' : '対戦使用可'}
          </span>
          <div className="deck-review-elements">
            {deck.elements.map(element => <ElementIcon key={element} element={element} size="sm" withLabel />)}
            {deck.elements.length === 0 && <span>無元素のみ</span>}
          </div>
        </div>
        {issues.length > 0 && <p className="deck-review-issue">{issues[0]}</p>}
        <div className="deck-review-types">
          <span>フォロワー {types.follower}</span><span>スペル {types.spell}</span><span>アミュレット {types.amulet}</span>
        </div>
        {deck.cards.length > 0 && <div className="deck-review-curve">
          <h3>PPコスト別の枚数</h3>
          <ol>{buckets.map((count, i) => <li key={i}>
            <span>{i === 8 ? '8+' : i} PP</span>
            <span className="deck-review-bar" aria-hidden="true"><i style={{ width: `${count / maxBucket * 100}%` }} /></span>
            <strong>{count}枚</strong>
          </li>)}</ol>
        </div>}
      </section>
      <section className="deck-review-card-section" aria-label="採用カード">
        <h3>採用カード <small>（{cards.length}種類）</small></h3>
        {cards.length === 0 ? <p>まだカードが入っていません。</p>
          : <div className="deck-review-card-grid">{cards.map(({card, count}) =>
            <div className="deck-review-card" key={card.id} title={`${card.name} ×${count}`}>
              <CardTile card={card} />
              <span className="deck-review-card-count">×{count}</span>
            </div>)}</div>}
      </section>
    </div>
    {onEdit && <footer className="deck-review-footer"><button type="button" onClick={onEdit}>このデッキを編集</button></footer>}
  </dialog>
}
