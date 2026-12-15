import { playGameSound } from '../audio/gameSound'
import { useEffect, useRef, useState } from 'react'
import { CardTile } from './CardTile'
import { CardDetail } from './CardDetail'
import { DeckReviewDialog } from './DeckReviewDialog'
import { BattleCardTooltip } from './BattleCardTooltip'
import { ElementIcon } from './ElementIcon'
import { productionCards } from '../data/productionCards'
import type { Card } from '../game/types'
import {
  DECK_SIZE, MAX_CARD_COPIES, MAX_DECK_ELEMENTS, SELECTABLE_ELEMENTS,
  getDeckCard, validateDeck, type DeckDefinition, type PlayableElement,
} from '../data/deckRules'
import './DeckBuilder.css'

const names: Record<PlayableElement,string> = {
  pyro:'炎', hydro:'水', cryo:'氷', electro:'雷',
  anemo:'風', geo:'岩', dendro:'草',
}

interface Props {
  title: string
  deck: DeckDefinition
  onChange: (deck: DeckDefinition) => void
  onBack: () => void
  backLabel?: string
  heading?: string
}

function DeckCardDetail({card,onClose}:{card:Card;onClose:()=>void}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = ref.current
    if (!node) return
    if (!node.open) node.showModal()
    return () => node.close()
  }, [])
  return <dialog ref={ref} className="card-detail-overlay deck-editor-card-dialog" aria-label="カード詳細"
    onCancel={event => { event.preventDefault(); onClose() }}>
    <CardDetail card={card} position={1} total={1} closeLabel="デッキ編集に戻る" onClose={onClose} />
  </dialog>
}

export function DeckBuilder({title,deck,onChange,onBack,backLabel = 'デッキ選択に戻る',heading = `${title}のデッキ編集`}:Props) {
  const [search,setSearch] = useState('')
  const [elementFilter,setElementFilter] = useState('all')
  const [costFilter,setCostFilter] = useState('all')
  const [onlySelected,setOnlySelected] = useState(false)
  const [mobilePane,setMobilePane] = useState<'pool' | 'deck'>('pool')
  const [reviewOpen,setReviewOpen] = useState(false)
  const [detailCard,setDetailCard] = useState<Card | null>(null)
  const [removingElement,setRemovingElement] = useState<PlayableElement | null>(null)
  const [hoveredCardId,setHoveredCardId] = useState<string | null>(null)
  const [tooltipPosition,setTooltipPosition] = useState({left:0,top:0})
  const showCardTooltip = (id:string,x:number,y:number) => {
    setHoveredCardId(id)
    const width=380
    setTooltipPosition({
      left: x+width+18 <= window.innerWidth ? x+18 : Math.max(8,x-width-18),
      top: Math.max(8,Math.min(y-90,window.innerHeight-510)),
    })
  }
  const counts = new Map<string,number>()
  for(const id of deck.cards)counts.set(id,(counts.get(id)??0)+1)
  const errors = validateDeck(deck)
  const eligible = productionCards.filter(c => c.implementationStatus === 'playable' && !c.token &&
    (c.element === 'none' || deck.elements.includes(c.element as PlayableElement)))
  const costs = [...new Set(eligible.map(c => c.cost))].sort((a,b) => a-b)
  const available = eligible
    .filter(c => elementFilter === 'all' || c.element === elementFilter)
    .filter(c => costFilter === 'all' || String(c.cost) === costFilter)
    .filter(c => !onlySelected || counts.has(c.id))
    .filter(c => !search.trim() || (c.name + ' ' + c.id + ' ' + c.description)
      .toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
    .sort((a,b) => a.cost - b.cost || a.id.localeCompare(b.id))

  const removeElement = (element: PlayableElement) => {
    onChange({elements:deck.elements.filter(e=>e!==element),
      cards:deck.cards.filter(id=>getDeckCard(id)?.element!==element)})
    if(elementFilter===element)setElementFilter('all')
    setCostFilter('all')
    setRemovingElement(null)
  }
  const toggleElement=(element:PlayableElement) => {
    if(deck.elements.includes(element)) {
      if (deck.cards.some(id=>getDeckCard(id)?.element===element)) setRemovingElement(element)
      else removeElement(element)
      return
    }
    if(deck.elements.length>=MAX_DECK_ELEMENTS)return
    setRemovingElement(null)
    onChange({...deck,elements:[...deck.elements,element]})
  }
  const resetFilters = () => {
    setSearch('')
    setElementFilter('all')
    setCostFilter('all')
    setOnlySelected(false)
  }

  const add=(id:string) => {
    if(deck.cards.length>=DECK_SIZE || (counts.get(id)??0)>=MAX_CARD_COPIES)return
    playGameSound('draw', 0, true)
    onChange({...deck,cards:[...deck.cards,id]})
  }
  const remove=(id:string) => {
    const index=deck.cards.lastIndexOf(id)
    if(index<0)return
    playGameSound('back', 0, true)
    onChange({...deck,cards:deck.cards.filter((_,i)=>i!==index)})
  }
  const entries=[...counts.entries()].map(([id,count])=>({card:getDeckCard(id),id,count}))
    .filter(({card})=>Boolean(card))
    .sort((a,b)=>(a.card?.cost??0)-(b.card?.cost??0)||a.id.localeCompare(b.id))

  return <main className="deck-builder">
    <header className="deck-builder-header">
      <div>
        <h1>{heading}</h1>
        <p>40枚・同名3枚まで・最大3元素。無元素はどのデッキにも採用できます。</p>
      </div>
      <div className="deck-builder-header-actions">
        <button type="button" className="deck-edit-review-button" onClick={() => setReviewOpen(true)}>内容を確認</button>
        <button type="button" data-sfx="back" onClick={onBack}>{backLabel}</button>
      </div>
    </header>

    <section className="deck-element-section" aria-label="使用する元素">
      <h2>使用する元素 <small>（{deck.elements.length} / 3種類）</small></h2>
      <div className="deck-element-buttons">
        {SELECTABLE_ELEMENTS.map(element=><button key={element} type="button"
          aria-pressed={deck.elements.includes(element)}
          className={deck.elements.includes(element)?'chosen':''}
          disabled={!deck.elements.includes(element)&&deck.elements.length>=3}
          onClick={()=>toggleElement(element)}>
          <ElementIcon element={element} size="sm" withLabel /> {deck.elements.includes(element)?'✓':''}
        </button>)}
      </div>
      <p className="deck-help">1〜2元素でも構築できます。採用カードがある元素を外すときは、取り除く枚数を確認できます。</p>
      {removingElement && <div className="deck-element-confirm" role="alert">
        <span>{names[removingElement]}元素と、採用中の{deck.cards.filter(id=>getDeckCard(id)?.element===removingElement).length}枚を外しますか？</span>
        <button type="button" onClick={() => removeElement(removingElement)}>元素とカードを外す</button>
        <button type="button" onClick={() => setRemovingElement(null)}>キャンセル</button>
      </div>}
    </section>

    <nav className="deck-editor-pane-switch" aria-label="編集の表示切り替え">
      <button type="button" aria-pressed={mobilePane === 'pool'} onClick={() => setMobilePane('pool')}>カードを追加</button>
      <button type="button" aria-pressed={mobilePane === 'deck'} onClick={() => setMobilePane('deck')}>現在のデッキ {deck.cards.length}/{DECK_SIZE}</button>
    </nav>
    <div className="deck-builder-columns" data-mobile-pane={mobilePane}>
      <section className="deck-pool" aria-label="カード候補">
        <h2>カードを追加</h2>
        <div className="deck-filter-controls">
          <label>カード検索
            <input type="search" value={search} onChange={e=>setSearch(e.target.value)}
              placeholder="カード名・ID・能力を検索"/>
          </label>
          <label>元素
            <select value={elementFilter} onChange={e=>setElementFilter(e.target.value)}>
              <option value="all">選択した元素＋無元素</option>
              <option value="none">無元素</option>
              {deck.elements.map(e=><option key={e} value={e}>{names[e]}</option>)}
            </select>
          </label>
          <label>PPコスト
            <select value={costFilter} onChange={e=>setCostFilter(e.target.value)}>
              <option value="all">すべて</option>
              {costs.map(cost=><option key={cost} value={cost}>{cost} PP</option>)}
            </select>
          </label>
        </div>
        <div className="deck-filter-actions">
          <button type="button" aria-pressed={onlySelected} onClick={()=>setOnlySelected(value=>!value)}>採用済みのみ</button>
          {(search || elementFilter !== 'all' || costFilter !== 'all' || onlySelected) &&
            <button type="button" onClick={resetFilters}>絞り込みを解除</button>}
          <span aria-live="polite">{available.length}種類</span>
        </div>
        <p className="deck-pool-guide">カードを選ぶと追加できます。［−］で外し、［詳細］で能力を確認できます。</p>
        <div className="deck-card-pool">
          {available.map(card=>{
            const count=counts.get(card.id)??0
            const enabled=deck.cards.length<DECK_SIZE&&count<MAX_CARD_COPIES
            return <div key={card.id} className="deck-pool-entry">
            <button type="button"
              className={['deck-card-tile',count>0?'deck-card-tile--included':''].filter(Boolean).join(' ')}
              disabled={!enabled && count===0}
              aria-label={`${card.name}：採用${count}枚、左クリックで追加、右クリックで削除`}
              data-sfx="silent" onClick={()=>add(card.id)}
              onContextMenu={event=>{event.preventDefault();remove(card.id)}}
              onMouseEnter={event=>showCardTooltip(card.id,event.clientX,event.clientY)}
              onMouseLeave={()=>setHoveredCardId(null)}
              onFocus={event=>{
                const rect=event.currentTarget.getBoundingClientRect()
                showCardTooltip(card.id,rect.right,rect.top+80)
              }}
              onBlur={()=>setHoveredCardId(null)}>
              <CardTile card={card} />
              {count > 0 && <span className="deck-tile-count" aria-hidden="true">×{count}</span>}
            </button>
            <div className="deck-pool-controls">
              <button type="button" aria-label={`${card.name}を1枚外す（候補）`}
                disabled={count===0} data-sfx="silent" onClick={()=>remove(card.id)}>−</button>
              <button type="button" aria-label={`${card.name}の詳細`}
                data-sfx="open" onClick={()=>{setHoveredCardId(null);setDetailCard(card)}}>詳細</button>
              <button type="button" aria-label={`${card.name}を1枚追加`}
                disabled={!enabled} data-sfx="silent" onClick={()=>add(card.id)}>＋</button>
            </div>
            </div>
          })}
          {available.length===0&&<p className="deck-pool-empty">該当するカードはありません。</p>}
        </div>
      </section>

      <section className="deck-selected" aria-label="現在のデッキ">
        <div className="deck-selected-heading">
          <h2>デッキ {deck.cards.length} / {DECK_SIZE}枚</h2>
          <button type="button" data-sfx="open" onClick={()=>setReviewOpen(true)}>内容を確認</button>
        </div>
        <div className="deck-progress" role="progressbar"
          aria-label="デッキ枚数" aria-valuenow={deck.cards.length} aria-valuemin={0}
          aria-valuemax={DECK_SIZE}>
          <span style={{width:`${Math.min(100,deck.cards.length/DECK_SIZE*100)}%`}}/>
        </div>
        {errors.length===0
          ? <p className="deck-valid">構築ルールを満たしています。このデッキで対戦できます。</p>
          : <div className="deck-errors" role="status">
              {errors.slice(0,6).map((error,i)=><p key={i}>{error}</p>)}
            </div>}
        <div className="deck-selected-list">
          {entries.map(({card,id,count})=><div className="deck-selected-row" key={id}>
            <span className="deck-selected-entry">{card && <ElementIcon element={card.element} size="xs" />} {card?.cost}PP {card?.name} ×{count}</span>
            <button type="button" data-sfx="silent" onClick={()=>remove(id)}
              aria-label={card?.name+'を1枚外す'}>－</button>
          </div>)}
          {entries.length===0&&<p>カードを追加してください。</p>}
        </div>
      </section>
    </div>
    {reviewOpen && <DeckReviewDialog name={title} deck={deck} onClose={() => setReviewOpen(false)} />}
    {detailCard && <DeckCardDetail card={detailCard} onClose={()=>setDetailCard(null)} />}
    {!reviewOpen && !detailCard && hoveredCardId && getDeckCard(hoveredCardId) && <div className="deck-hover-tooltip"
      style={{left:tooltipPosition.left,top:tooltipPosition.top}}>
      <BattleCardTooltip card={getDeckCard(hoveredCardId)!} ownerLabel="カード候補" />
    </div>}
  </main>
}
