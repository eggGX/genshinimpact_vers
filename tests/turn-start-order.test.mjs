import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const vite = await createServer({
  server: { middlewareMode: true, hmr: false },
  appType: 'custom', logLevel: 'error',
})
after(async () => { await vite.close() })
const engine = await vite.ssrLoadModule('/src/game/engine.ts')
const { beginPresentation, describePresentationChange } = await vite.ssrLoadModule('/src/game/presentation.ts')

function nextTurnSetup(deck) {
  let state = engine.createInitialGameState()
  state = engine.confirmMulligan(state, [])
  state = engine.confirmMulligan(state, [])
  const [current, next] = state.players
  next.hand = []
  next.deck = deck
  next.crests = [{ id: 'C124', turnsRemaining: -1, usedElements: [] },
    { id: 'C010', turnsRemaining: 1, usedElements: [] }]
  next.amulets = [{ instanceId: 'expiring-cardinal', cardId: 'C118', turnsRemaining: 1 }]
  current.field = [{
    instanceId: 'cardinal-target', cardId: 'C001', attack: 1, health: 2, maxHealth: 2,
    aura: [], shield: { normal: 0, crystallize: 0 }, keywords: [],
    canAttack: false, hasAttacked: false, skillUsed: false, burstUsed: false,
  }]
  return beginPresentation(state)
}

test('owner turn-start countdown and expiry Last Word precede the normal draw', () => {
  const result = engine.endTurn(nextTurnSetup(['C026']))
  const draw = result.presentationFrames.findIndex(frame => frame.label === '次のプレイヤーがカードをドロー')
  const countdown = result.presentationFrames.findIndex(frame => frame.label === '自分のターン開始時：カウントダウン')
  assert.ok(countdown >= 0 && countdown < draw)
  const preDraw = result.presentationFrames[countdown].state
  assert.deepEqual(preDraw.players[1].hand, [])
  assert.deepEqual(preDraw.players[1].deck, ['C026'])
  assert.deepEqual(preDraw.players[1].crests.map(crest => crest.id), ['C124'])
  assert.deepEqual(preDraw.players[1].amulets, [])
  assert.deepEqual(preDraw.players[1].graveyard, ['C118'])
  const beforeLastWord = result.presentationFrames.find(
    frame => frame.label === '諭示裁定カーディナル：カウントダウン終了',
  ).state
  assert.deepEqual(beforeLastWord.players[1].graveyard, ['C118'])
  assert.equal(beforeLastWord.players[0].field.length, 1)
  assert.deepEqual(preDraw.players[0].field, [])
  assert.ok(preDraw.players[0].graveyard.includes('C001'))
  assert.deepEqual(result.players[1].hand, ['C026'])
  assert.equal(result.winnerId, null)
})

test('empty deck still loses at its normal draw, after turn-start resolution', () => {
  const result = engine.endTurn(nextTurnSetup([]))
  assert.equal(result.currentPlayerId, 'player2')
  assert.equal(result.winnerId, 'player1')
  assert.deepEqual(result.players[1].amulets, [])
  assert.ok(result.players[0].graveyard.includes('C001'))
})

test('expired amulets enter only their owner’s graveyard; expired crests do not', () => {
  const state = nextTurnSetup(['C026'])
  const [current, next] = state.players
  current.amulets = [{ instanceId: 'opponent-furnace', cardId: 'C119', turnsRemaining: 1 }]
  next.amulets = [
    { instanceId: 'expired-one', cardId: 'C119', turnsRemaining: 1 },
    { instanceId: 'survivor', cardId: 'C119', turnsRemaining: 2 },
    { instanceId: 'expired-two', cardId: 'C119', turnsRemaining: 1 },
  ]
  next.graveyard = ['C116', 'C119']
  const result = engine.endTurn(state)
  assert.deepEqual(result.players[0].graveyard, current.graveyard)
  assert.deepEqual(result.players[0].amulets, current.amulets)
  assert.deepEqual(result.players[1].amulets, [
    { instanceId: 'survivor', cardId: 'C119', turnsRemaining: 1 },
  ])
  assert.deepEqual(result.players[1].graveyard, ['C116', 'C119', 'C119', 'C119'])
  const changes = describePresentationChange(state, result)
  assert.equal(changes.filter(change => change === 'クルースニクの炉 が破壊された').length, 2)
  assert.deepEqual(result.players[1].crests.map(crest => crest.id), ['C124'])
})
