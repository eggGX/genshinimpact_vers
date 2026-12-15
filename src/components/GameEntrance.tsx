import { useEffect, useRef } from 'react'
import { getCard } from '../game/engine'
import { CardFace } from './CardFace'
import './GameEntrance.css'

export type EntranceDestination = 'cpu' | 'friend' | 'decks' | 'cards'

const entrances = [
  { id: 'cpu', title: 'CPU対戦', hint: 'デッキを選んで、ひとりで対戦', tag: 'SOLO' },
  { id: 'friend', title: 'フレンド対戦', hint: 'ルームを作成・参加して対戦', tag: 'ONLINE' },
  { id: 'decks', title: 'デッキ管理', hint: 'デッキの登録・確認・編集', tag: 'DECKS' },
  { id: 'cards', title: 'カード一覧', hint: 'カードやトークンを調べる', tag: 'COLLECTION' },
] as const

const iconPaths: Record<EntranceDestination, string> = {
  cpu: 'M4 20l5-5m6-6l5-5m-5 5l-2-2 7-3-3 7-2-2M4 4l7 3-4 4-3-7zm5 5l10 10m-4 1l5-5M4 15l5 5',
  friend: 'M8 16l-2 2a3 3 0 004 4l5-5a3 3 0 000-4m1-5l2-2a3 3 0 00-4-4L9 7a3 3 0 000 4m0 4l6-6',
  decks: 'M6 6h12v15H6zM3 17V3h12m-6 9h6m-6 4h6',
  cards: 'M3 4h7v7H3zm11 0h7v7h-7zM3 15h7v6H3zm11 0h7v6h-7z',
}

const showcase = ['C127', 'C128', 'C129']

type Props = {
  screen: 'title' | 'home'
  onStart: () => void
  onTitle: () => void
  onNavigate: (destination: EntranceDestination) => void
}

export function GameEntrance({ screen, onStart, onTitle, onNavigate }: Props) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (screen === 'home') heading.current?.focus({ preventScroll: true })
  }, [screen])

  if (screen === 'title') {
    return <main className="entrance entrance--title">
      <div className="entrance-title-content">
        <div className="entrance-showcase" aria-hidden="true">
          <span className="entrance-orbit" />
          {showcase.map(id => {
            const card = getCard(id)
            return card && <div className="entrance-showcase-card" key={id}><CardFace card={card} /></div>
          })}
        </div>
        <p className="entrance-kicker">Elemental Duel</p>
        <h1>原神カードゲーム</h1>
        <button type="button" className="entrance-start" onClick={onStart}>
          <span aria-hidden="true">✦</span> ゲームをはじめる <span aria-hidden="true">✦</span>
        </button>
      </div>
    </main>
  }

  return <main className="entrance entrance--home">
    <header className="entrance-header">
      <div className="entrance-brand"><span aria-hidden="true">✦</span>原神カードゲーム</div>
      <button type="button" className="entrance-back" onClick={onTitle}>タイトルへ戻る</button>
    </header>
    <div className="entrance-home-content">
      <p className="entrance-kicker">Elemental Duel</p>
      <h1 ref={heading} tabIndex={-1}>ホーム</h1>
      <nav className="entrance-menu" aria-label="メインメニュー">
        {entrances.map(({ id, title, hint, tag }) =>
          <button type="button" key={id} className={`entrance-option entrance-option--${id}`}
            onClick={() => onNavigate(id)}>
            <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.4"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={iconPaths[id]} /></svg>
            <span className="entrance-option-copy">
              <small aria-hidden="true">{tag}</small>
              <strong>{title}</strong>
              <span>{hint}</span>
            </span>
            <span className="entrance-option-arrow" aria-hidden="true">›</span>
          </button>
        )}
      </nav>
    </div>
  </main>
}
