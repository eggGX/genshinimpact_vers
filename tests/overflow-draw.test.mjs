import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' })
after(async () => { await vite.close() })
const { createInitialGameState, endTurn, playCard } = await vite.ssrLoadModule('/src/game/engine.ts')
const { beginPresentation, describePresentationChange, destroyedFollowerIds } = await vite.ssrLoadModule('/src/game/presentation.ts')
const { recordOnlineAction } = await vite.ssrLoadModule('/server/src/onlinePresentation.ts')
const stateFor = (index, count, deck) => {
  const state = createInitialGameState()
  state.phase = 'main'
  state.players[index].hand = Array(count).fill('C026')
  state.players[index].deck = deck
  state.players[index].maxPp = state.players[index].pp = 10
  state.players[index].graveyard = ['C119']
  state.players[index].destroyedFollowerCardIds = ['C003']
  return state
}

test('turn draw at nine cards consumes the deck top and adds to grave without recording a death', () => {
  const before = stateFor(1, 9, ['C004', 'C001']) // C004 has a Last Word.
  const after = endTurn(beginPresentation(before))
  const p = after.players[1]
  assert.deepEqual(p.hand, before.players[1].hand)
  assert.deepEqual(p.deck, ['C001'])
  assert.deepEqual(p.graveyard, ['C119', 'C004'])
  assert.deepEqual(p.destroyedFollowerCardIds, ['C003'])
  assert.deepEqual(p.field, [])
  assert.equal(p.overflowDrawCount, 1)
  assert.equal(after.winnerId, null)
  assert.equal(destroyedFollowerIds(before.players[1], p).size, 0)
  assert.ok(describePresentationChange(before, after).some(line => line.includes('手札上限のため1枚を墓場へ')))
  assert.ok(!describePresentationChange(before, after).some(line => line.includes('破壊された')))
})

test('draw at eight cards fills the ninth slot and does not increment the graveyard', () => {
  const before = stateFor(1, 8, ['C004', 'C001'])
  const p = endTurn(before).players[1]
  assert.equal(p.hand.length, 9)
  assert.equal(p.hand.at(-1), 'C004')
  assert.deepEqual(p.graveyard, ['C119'])
  assert.equal(p.overflowDrawCount ?? 0, 0)
})

test('two successive effect draws fill the ninth slot, then send only the excess to grave', () => {
  const before = stateFor(0, 8, ['C004', 'C001', 'C002'])
  before.players[0].amulets = ['a','b'].map(instanceId => ({instanceId,cardId:'C107',turnsRemaining:3}))
  const after = endTurn(beginPresentation(before))
  const p = after.players[0]
  assert.equal(p.hand.length, 9)
  assert.equal(p.hand.at(-1), 'C004')
  assert.deepEqual(p.deck, ['C002'])
  assert.deepEqual(p.graveyard, ['C119', 'C001'])
  assert.deepEqual(p.destroyedFollowerCardIds, ['C003'])
  assert.equal(p.overflowDrawCount, 1)
})

test('drawing from an empty deck still loses even with a full hand', () => {
  const before = stateFor(1, 9, [])
  const after = endTurn(before)
  assert.equal(after.winnerId, 'player1')
  assert.deepEqual(after.players[1].graveyard, ['C119'])
  assert.equal(after.players[1].overflowDrawCount ?? 0, 0)
})

test('online replay includes the overflow count at the resolved turn draw', () => {
  const before = stateFor(1, 9, ['C004', 'C001'])
  const {next,event} = recordOnlineAction(before, {type:'endTurn'}, 42)
  assert.deepEqual(next.players[1].graveyard, ['C119','C004'])
  assert.equal(event.frames[0].state.players[1].overflowDrawCount ?? 0, 0)
  assert.equal(event.frames.at(-1).state.players[1].overflowDrawCount, 1)
})

test('fanfare draw uses the slot vacated by the played card', () => {
  const before = stateFor(0, 9, ['C004', 'C001'])
  before.players[0].hand[0] = 'C035'
  const p = playCard(before, 'player1', 0).players[0]
  assert.equal(p.hand.length, 9)
  assert.equal(p.hand.at(-1), 'C004')
  assert.equal(p.overflowDrawCount ?? 0, 0)
  assert.deepEqual(p.graveyard, ['C119'])
})
