import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'

const vite = await createServer({
  server: { middlewareMode: true, hmr: false },
  appType: 'custom', logLevel: 'error',
})
after(async () => { await vite.close() })
const { parseSavedDecks, copyDeck } = await vite.ssrLoadModule('/src/data/savedDecks.ts')
const { createStarterDeck, validateDeck } = await vite.ssrLoadModule('/src/data/deckRules.ts')

const asSource = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')

test('multiple named decks load and preserve all forty cards', () => {
  const deck1 = createStarterDeck(['pyro', 'hydro', 'cryo'])
  const deck2 = createStarterDeck(['electro', 'anemo', 'dendro'])
  assert.deepEqual(validateDeck(deck1), [])
  assert.deepEqual(validateDeck(deck2), [])
  const stored = [{ id: 'one', name: '炎水', deck: deck1 }, { id: 'two', name: '雷風', deck: deck2 }]
  const restored = parseSavedDecks(JSON.stringify(stored))
  assert.equal(restored.length, 2)
  assert.deepEqual(restored.map(x => x.name), ['炎水', '雷風'])
  assert.deepEqual(restored[1].deck, deck2)
})

test('editing a match copy never changes the saved deck', () => {
  const original = createStarterDeck(['pyro','hydro','cryo'])
  const saved = [{ id:'main', name:'登録済み', deck: original }]
  const restored = parseSavedDecks(JSON.stringify(saved))
  const selectedForMatch = copyDeck(restored[0].deck)
  selectedForMatch.cards.pop()
  selectedForMatch.elements.pop()
  assert.equal(restored[0].deck.cards.length, 40)
  assert.equal(restored[0].deck.elements.length, 3)
})

test('corrupt, duplicate and invalid decks are not loaded', () => {
  const valid = createStarterDeck(['pyro','hydro','cryo'])
  const entries = [
    { id:'ok', name:'使用可能', deck:valid },
    { id:'ok', name:'重複', deck:valid },
    { id:'missing', name:'不完全', deck:{ ...valid, cards:[] } },
    { id:'bad', name:'壊れたカード', deck:{elements:['invalid'],cards:valid.cards} },
    { id:'blank', name:'   ', deck:valid },
    null,
  ]
  const parsed = parseSavedDecks(JSON.stringify(entries))
  assert.deepEqual(parsed.map(x => x.id), ['ok'])
  assert.deepEqual(parseSavedDecks('{'), [])
  assert.deepEqual(parseSavedDecks(null), [])
})

test('local and online setup both expose saved deck selection', () => {
  const app = asSource('src/App.tsx')
  const lobby = asSource('src/components/FriendRoomLobby.tsx')
  assert.match(asSource('src/components/GameEntrance.tsx'), /id: 'decks', title: 'デッキ確認'/)
  assert.match(app, /<SavedDeckPicker savedDecks=\{savedDecks\}/)
  assert.match(lobby, /<SavedDeckPicker savedDecks=\{savedDecks\}/)
  assert.match(app, /persistSavedDecks\(savedDecks\)/)
  assert.match(lobby, /disabled=\{pending \|\| Boolean\(myReady\)\}/)
})

test('read-only review counts copies and uses the same amulet card faces as the editor', async () => {
  const React = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { DeckReviewDialog } = await vite.ssrLoadModule('/src/components/DeckReviewDialog.tsx')
  const deck = { elements: ['hydro'], cards: ['C118', 'C118', 'C001'] }
  const html = renderToStaticMarkup(React.createElement(DeckReviewDialog,{
    name:'確認用デッキ',deck,onClose:()=>{},
  }))
  assert.match(html,/3 \/ 40枚/)
  assert.match(html,/フォロワー 1/)
  assert.match(html,/アミュレット 2/)
  assert.match(html,/採用カード <small>（2種類）/)
  assert.match(html,/class="deck-review-card-count">×2/)
  assert.match(html,/\/card-frames\/amulet\/silver.png/)
  assert.doesNotMatch(html,/このデッキを編集/)
  assert.deepEqual(deck.cards,['C118','C118','C001'])
})

test('leaving a dirty draft opens a modal and only dirty drafts guard browser navigation', () => {
  const manager = asSource('src/components/DeckManager.tsx')
  assert.match(manager, /if \(hasUnsavedChanges\) \{[^}]*setDiscardPending\(true\)/)
  assert.match(manager, /if \(!hasUnsavedChanges\) return[\s\S]*addEventListener\('beforeunload', warnBeforeLeaving\)/)
  assert.match(manager, /removeEventListener\('beforeunload', warnBeforeLeaving\)/)
  assert.match(manager, /node\.showModal\(\)/)
  assert.match(manager, /safeButton\.current\?\.focus\(\)/)
  assert.match(manager, /onCancel=\{event => \{ event\.preventDefault\(\); finish\(onContinue\)/)
})

test('title and each menu expose only the intended destinations', async () => {
  const React = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { GameEntrance } = await vite.ssrLoadModule('/src/components/GameEntrance.tsx')
  const render = screen => renderToStaticMarkup(React.createElement(GameEntrance, { screen }))
  const title = render('title')
  assert.match(title, /class="entrance-title-accessible-name">七聖召喚EX/)
  assert.match(title, /traveler-title\.webp/)
  assert.match(title, /class="entrance-title-hit" aria-label="ゲームをはじめる"/)
  assert.match(title, /class="entrance-fullscreen"/)
  for (const [screen, expected] of [
    ['home', ['対戦', 'カード管理']],
    ['battle-menu', ['ひとりで', '友達と']],
    ['card-menu', ['デッキ登録', 'デッキ確認', 'カード一覧']],
  ]) {
    const results = [...render(screen).matchAll(/<strong>([^<]+)<\/strong>/g)].map(m => m[1])
    assert.deepEqual(results, expected)
  }
})

test('deck registration opens an empty draft and deck review opens the list', async () => {
  const React = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { DeckManager } = await vite.ssrLoadModule('/src/components/DeckManager.tsx')
  const render = mode => renderToStaticMarkup(React.createElement(DeckManager, {
    mode, savedDecks: [], onBack() {}, onChange() {},
  }))
  assert.match(render('register'), /新規デッキを登録/)
  assert.match(render('register'), /0 \/ 40枚/)
  assert.doesNotMatch(render('register'), /登録済みデッキはまだありません/)
  assert.match(render('review'), /登録済みデッキはまだありません/)
  assert.doesNotMatch(render('review'), /新規デッキを登録/)
})
