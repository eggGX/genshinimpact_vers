import { useEffect, useRef, useState } from 'react'
import { GameCredits } from './GameCredits'
import './GameEntrance.css'

export type EntranceMenu = 'home' | 'battle-menu' | 'card-menu'
export type EntranceDestination = EntranceMenu | 'cpu' | 'friend' | 'register' | 'decks' | 'cards'

const menus = {
  home: [
    { id: 'battle-menu', title: '対戦', hint: 'ひとりで、または友達と対戦', tag: 'BATTLE' },
    { id: 'card-menu', title: 'カード管理', hint: 'デッキを作る、カードを調べる', tag: 'CARDS' },
  ],
  'battle-menu': [
    { id: 'cpu', title: 'ひとりで', hint: 'デッキを選んでCPUと対戦', tag: 'SOLO' },
    { id: 'friend', title: '友達と', hint: 'ルームを作成・参加して対戦', tag: 'ONLINE' },
  ],
  'card-menu': [
    { id: 'register', title: 'デッキ登録', hint: '新しいデッキを作成する', tag: 'NEW DECK' },
    { id: 'decks', title: 'デッキ確認', hint: '登録済みデッキの確認・編集', tag: 'MY DECKS' },
    { id: 'cards', title: 'カード一覧', hint: 'カードやトークンを調べる', tag: 'COLLECTION' },
  ],
} as const
const menuTitles: Record<EntranceMenu, string> = { home: 'ホーム', 'battle-menu': '対戦', 'card-menu': 'カード管理' }

const swords = 'M4 20l5-5m6-6l5-5m-5 5l-2-2 7-3-3 7-2-2M4 4l7 3-4 4-3-7zm5 5l10 10m-4 1l5-5M4 15l5 5'
const stack = 'M6 6h12v15H6zM3 17V3h12m-6 9h6m-6 4h6'
const iconPaths: Record<Exclude<EntranceDestination, 'home'>, string> = {
  'battle-menu': swords, cpu: swords,
  friend: 'M8 16l-2 2a3 3 0 004 4l5-5a3 3 0 000-4m1-5l2-2a3 3 0 00-4-4L9 7a3 3 0 000 4m0 4l6-6',
  'card-menu': stack, decks: stack,
  register: 'M5 3h14v18H5zM8 12h8m-4-4v8',
  cards: 'M3 4h7v7H3zm11 0h7v7h-7zM3 15h7v6H3zm11 0h7v6h-7z',
}

type Props = {
  screen: 'title' | EntranceMenu
  onStart: () => void
  onTitle: () => void
  onNavigate: (destination: EntranceDestination) => void
}

function TitleScreen({ onStart }: { onStart: () => void }) {
  const [fullscreen, setFullscreen] = useState(() => typeof document !== 'undefined' && Boolean(document.fullscreenElement))
  const [notice, setNotice] = useState('')
  useEffect(() => {
    const sync = () => { setFullscreen(Boolean(document.fullscreenElement)); setNotice('') }
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else if (document.fullscreenEnabled && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen()
      } else {
        setNotice('このブラウザではフルスクリーンに切り替えられません。')
      }
    } catch {
      setNotice('フルスクリーンに切り替えられませんでした。')
    }
  }

  const assetRoot = `${import.meta.env.BASE_URL}images/title`
  return <main className="entrance entrance--title">
    <picture className="entrance-title-art" aria-hidden="true">
      <source media="(max-aspect-ratio: 4/5)" srcSet={`${assetRoot}/traveler-title-mobile.webp`} />
      <img src={`${assetRoot}/traveler-title.webp`} alt="" fetchPriority="high" draggable={false} />
    </picture>
    <div className="entrance-title-atmosphere" aria-hidden="true" />
    <div className="entrance-title-copy">
      {/* The supplied splash illustration already includes the title. */}
      <h1 className="entrance-title-accessible-name">七聖召喚EX</h1>
      <p className="entrance-title-prompt" aria-hidden="true">TAP TO START</p>
    </div>
    <button type="button" className="entrance-title-hit" aria-label="ゲームをはじめる" data-sfx="enter" onClick={onStart} />
    <button type="button" className="entrance-fullscreen" onClick={toggleFullscreen}
      aria-pressed={fullscreen} aria-label={fullscreen ? 'フルスクリーンを解除' : 'フルスクリーン'}>
      <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.7"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={fullscreen ? 'M9 4v5H4m11-5v5h5M4 15h5v5m11-5h-5v5' : 'M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5'} />
      </svg>
      <span>{fullscreen ? '通常表示' : 'フルスクリーン'}</span>
    </button>
    <p className="entrance-fullscreen-notice" role="status">{notice}</p>
  </main>
}

export function GameEntrance({ screen, onStart, onTitle, onNavigate }: Props) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (screen !== 'title') heading.current?.focus({ preventScroll: true })
  }, [screen])

  if (screen === 'title') return <TitleScreen onStart={onStart} />

  const isHome = screen === 'home'
  return <main className="entrance entrance--home">
    <header className="entrance-header">
      <div className="entrance-brand"><span aria-hidden="true">✦</span>七聖召喚EX</div>
      <button type="button" className="entrance-back" data-sfx="back" onClick={isHome ? onTitle : () => onNavigate('home')}>
        {isHome ? 'タイトルへ戻る' : 'ホームへ戻る'}
      </button>
    </header>
    <div className="entrance-home-content">
      <p className="entrance-kicker">Elemental Duel</p>
      <h1 ref={heading} tabIndex={-1}>{menuTitles[screen]}</h1>
      <nav className="entrance-menu" aria-label={isHome ? 'メインメニュー' : menuTitles[screen]}>
        {menus[screen].map(({ id, title, hint, tag }) =>
          <button type="button" key={id} className={`entrance-option entrance-option--${id}`}
            data-sfx="open" onClick={() => onNavigate(id)}>
            <span className="entrance-option-sigil" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.4"
                strokeLinecap="round" strokeLinejoin="round"><path d={iconPaths[id]} /></svg>
            </span>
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
    {isHome && <GameCredits />}
  </main>
}
