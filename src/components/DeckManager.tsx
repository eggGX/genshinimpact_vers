import { useEffect, useId, useRef, useState } from 'react'
import { playGameSound } from '../audio/gameSound'
import { DeckBuilder } from './DeckBuilder'
import { DeckReviewDialog } from './DeckReviewDialog'
import { ElementIcon } from './ElementIcon'
import { DECK_SIZE, validateDeck, type DeckDefinition } from '../data/deckRules'
import { copyDeck, type SavedDeck } from '../data/savedDecks'
import './DeckManager.css'

interface Props {
  savedDecks: SavedDeck[]
  onChange: (decks: SavedDeck[]) => void
  onBack: () => void
  mode: 'register' | 'review'
}

function freshDeck(): DeckDefinition {
  return { elements: [], cards: [] }
}

function DiscardDeckDialog({ editing, onDiscard, onContinue }: {
  editing: boolean
  onDiscard: () => void
  onContinue: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const safeButton = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const messageId = useId()

  useEffect(() => {
    const node = dialog.current
    if (!node) return
    if (!node.open) node.showModal()
    safeButton.current?.focus()
    return () => node.close()
  }, [])

  const finish = (action: () => void) => {
    dialog.current?.close()
    action()
  }

  return <dialog className="deck-discard-dialog" ref={dialog} aria-labelledby={titleId} aria-describedby={messageId}
    onCancel={event => { event.preventDefault(); finish(onContinue) }}>
    <h2 id={titleId}>保存せずに戻りますか？</h2>
    <p id={messageId}>{editing
      ? '今回の変更は破棄され、最後に保存した内容が残ります。'
      : 'まだ登録されていないため、作成中のデッキは失われます。'}</p>
    <div className="deck-discard-actions">
      <button type="button" ref={safeButton} onClick={() => finish(onContinue)}>編集を続ける</button>
      <button type="button" className="deck-discard-confirm" data-sfx="cancel" onClick={() => finish(onDiscard)}>保存せずに戻る</button>
    </div>
  </dialog>
}

export function DeckManager({ savedDecks, onChange, onBack, mode }: Props) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState<DeckDefinition | null>(() => mode === 'register' ? freshDeck() : null)
  const [registrationComplete, setRegistrationComplete] = useState(false)
  const fromRegistration = mode === 'register' && !registrationComplete
  const [name, setName] = useState('')
  const [message, setMessage] = useState('')
  const [deleteId, setDeleteId] = useState<string | null>(null)

  const [reviewId, setReviewId] = useState<string | null>(null)
  const [savedNotice, setSavedNotice] = useState('')
  const [discardPending, setDiscardPending] = useState(false)
  const [baseline, setBaseline] = useState(() => mode === 'register' ? JSON.stringify(['', freshDeck()]) : '')
  const reviewing = savedDecks.find(deck => deck.id === reviewId)

  const hasUnsavedChanges = draft !== null && baseline !== JSON.stringify([name, draft])
  useEffect(() => {
    if (!hasUnsavedChanges) return
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnBeforeLeaving)
    return () => window.removeEventListener('beforeunload', warnBeforeLeaving)
  }, [hasUnsavedChanges])

  const openEditor = (deck: DeckDefinition, deckName: string, id: string | null) => {
    setEditingId(id)
    const next = copyDeck(deck)
    setDraft(next)
    setName(deckName)
    setMessage('')
    setDiscardPending(false)
    setBaseline(JSON.stringify([deckName, next]))
  }
  const startNew = () => openEditor(freshDeck(), '', null)
  const startEdit = (saved: SavedDeck) => openEditor(saved.deck, saved.name, saved.id)
  const startCopy = (saved: SavedDeck) => {
    const suffix = '（コピー）'
    openEditor(saved.deck, saved.name.slice(0, 40 - suffix.length) + suffix, null)
  }
  const closeEditor = () => {
    setDraft(null)
    setMessage('')
    setDiscardPending(false)
    setEditingId(null)
  }
  const leaveEditor = () => {
    if (fromRegistration) onBack()
    else closeEditor()
  }
  const requestCloseEditor = () => {
    if (hasUnsavedChanges) {
      playGameSound('warn', 0, true)
      setDiscardPending(true)
    } else leaveEditor()
  }

  const saveDraft = () => {
    if (!draft) return
    const trimmed = name.trim()
    if (!trimmed || trimmed.length > 40) {
      playGameSound('warn', 0, true)
      setMessage('デッキ名を1〜40文字で入力してください。')
      return
    }
    const errors = validateDeck(draft)
    if (errors.length) {
      playGameSound('warn', 0, true)
      setMessage(errors[0])
      return
    }
    const id = editingId ?? `deck-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    const saved: SavedDeck = { id, name: trimmed, deck: copyDeck(draft) }
    playGameSound('save', 0, true)
    onChange(editingId
      ? savedDecks.map(deck => deck.id === editingId ? saved : deck)
      : [...savedDecks, saved])
    setSavedNotice(editingId ? '変更を保存しました。' : 'デッキを登録しました。')
    setReviewId(id)
    if (fromRegistration) setRegistrationComplete(true)
    closeEditor()
  }

  if (draft) {
    const errors = validateDeck(draft)
    return <div className={editingId ? "game deck-workshop" : "game"}>
      <div className="deck-manager-savebar" role="region" aria-label="デッキ保存">
        <label htmlFor="saved-deck-name">デッキ名</label>
        <input id="saved-deck-name" type="text" maxLength={40} value={name}
          onChange={event => { setName(event.target.value); setMessage('') }}
          placeholder="例：炎水蒸発デッキ" />
        <strong className="deck-manager-draft-count">{draft.cards.length} / {DECK_SIZE}枚</strong>
        <button type="button" data-sfx="silent" data-ui-tone="primary" onClick={saveDraft} disabled={errors.length > 0 || !name.trim()}>
          {editingId ? '変更を保存' : 'このデッキを登録'}
        </button>
        {message
          ? <small role="alert">{message}</small>
          : <small>{errors[0] ?? (name.trim() ? '保存すると、このブラウザに登録されます。' : '保存するにはデッキ名を入力してください。')}</small>}
      </div>
      <DeckBuilder title={name.trim() || '作成中のデッキ'} heading={editingId ? '登録デッキを編集' : '新規デッキを登録'}
        deck={draft} onChange={next => { setDraft(next); setMessage('') }} onBack={requestCloseEditor}
        backLabel={fromRegistration ? 'カード管理へ戻る' : 'デッキ確認へ戻る'} />
      {discardPending && <DiscardDeckDialog editing={editingId !== null}
        onContinue={() => setDiscardPending(false)} onDiscard={leaveEditor} />}
    </div>
  }

  return <div className="game">
    <header className="game-header">
      <h1>七聖召喚EX</h1>
      <span>デッキ確認</span>
      <button type="button" data-sfx="back" onClick={onBack}>カード管理へ戻る</button>
    </header>
    <main className="deck-manager">
      <div className="deck-manager-heading">
        <div>
          <h2>登録済みデッキ</h2>
          <p>対戦前にデッキを作成して保存できます。ローカル・オンラインの両方で使用できます。</p>
        </div>
        <button type="button" data-sfx="open" data-ui-tone="primary" onClick={startNew}>＋ 新しいデッキを作成</button>
      </div>
      {savedDecks.length === 0
        ? <div className="deck-manager-empty">登録済みデッキはまだありません。「新しいデッキを作成」から40枚のデッキを登録できます。</div>
        : <div className="deck-manager-grid">{savedDecks.map(saved => <section className="deck-manager-card" key={saved.id}>
            <h3>{saved.name}</h3>
            <div className="deck-manager-elements">
              {saved.deck.elements.map(element => <ElementIcon key={element} element={element} size="sm" withLabel />)}
            </div>
            <p>カード {saved.deck.cards.length}枚 · {validateDeck(saved.deck).length ? '要修正' : '使用可能'}</p>
            <div className="deck-manager-actions">
              <button type="button" className="deck-review-button" data-sfx="open" onClick={() => { setSavedNotice(''); setReviewId(saved.id) }}>内容を確認</button>
              <button type="button" onClick={() => startEdit(saved)}>編集</button>
              <button type="button" onClick={() => startCopy(saved)}>複製</button>
              {deleteId === saved.id
                ? <><button type="button" data-ui-tone="danger" onClick={() => {
                    onChange(savedDecks.filter(deck => deck.id !== saved.id))
                    setDeleteId(null)
                  }}>削除を確定</button>
                  <button type="button" onClick={() => setDeleteId(null)}>キャンセル</button></>
                : <button type="button" data-ui-tone="danger" onClick={() => setDeleteId(saved.id)}>削除</button>}
            </div>
          </section>)}</div>}
      <p className="deck-manager-storage-note">※ ブラウザ内保存のため、別の端末・ブラウザには自動で同期されません。閲覧データを削除すると登録デッキも消える場合があります。</p>
    </main>
    {reviewing && <DeckReviewDialog name={reviewing.name} deck={reviewing.deck} notice={savedNotice}
      onClose={() => { setReviewId(null); setSavedNotice('') }}
      onEdit={() => { setSavedNotice(''); startEdit(reviewing) }} />}
  </div>
}
