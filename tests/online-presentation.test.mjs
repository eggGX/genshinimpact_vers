import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const vite = await createServer({
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
  logLevel: 'error',
})
after(async () => { await vite.close() })
const engine = await vite.ssrLoadModule('/src/game/engine.ts')
const { recordOnlineAction } = await vite.ssrLoadModule('/server/src/onlinePresentation.ts')

function started() {
  let state = engine.createInitialGameState()
  state = engine.confirmMulligan(state, [])
  state = engine.confirmMulligan(state, [])
  state.players[0].pp = 10
  state.players[0].maxPp = 10
  state.players[0].hand = ['C001']
  return state
}

test('online card play records accurate server-authoritative frames and name', () => {
  const state = started()
  const { next, event } = recordOnlineAction(state, {type:'play',handIndex:0}, 3)
  assert.equal(event.revision, 3)
  assert.equal(event.actorId, 'player1')
  assert.equal(event.playedCardId, 'C001')
  assert.match(event.title, /空.*ヒルチャール/)
  assert.equal(event.frames[0].state.players[0].field.length, 0)
  assert.ok(next.players[0].field.some(f => f.cardId === 'C001'))
  assert.ok(event.frames.at(-1).state.players[0].field.some(f => f.cardId === 'C001'))
  assert.ok(event.frames.every(f => f.state.presentationFrames === undefined))
  assert.deepEqual(state.players[0].hand, ['C001'])
})

test('end turn is recorded with a new-turn snapshot', () => {
  const state = started()
  const { next, event } = recordOnlineAction(state, {type:'endTurn'}, 4)
  assert.match(event.title, /空.*ターン終了/)
  assert.equal(event.playedCardId, undefined)
  assert.equal(next.currentPlayerId, 'player2')
  assert.equal(event.frames[0].state.currentPlayerId,'player1')
  assert.equal(event.frames.at(-1).state.currentPlayerId,'player2')
})

test('invalid online actions do not create fake animation entries', () => {
  const state = started()
  assert.throws(() => recordOnlineAction(state, {type:'play',handIndex:8}, 5), /実行できない/)
})

test('a targeted card play reveals only the card actually played', () => {
  const state = started()
  state.players[0].hand = ['C001', 'C042']
  state.players[1].field = [{
    instanceId:'enemy-test',cardId:'C001',attack:1,health:4,maxHealth:4,
    skillUsed:false,burstUsed:false,aura:[],shield:{normal:0,crystallize:0},
    canAttack:false,hasAttacked:false,keywords:[],
  }]
  const { event } = recordOnlineAction(state, {type:'play',handIndex:1,targetId:'enemy-test'}, 6)
  assert.equal(event.playedCardId, 'C042')
  assert.notEqual(event.playedCardId, 'C001')
})

test('Raiden appears first, then creates a private-hand card without consuming the deck', () => {
  const state = started()
  state.players[0].hand = ['C127', 'token-musou-no-hitotachi', 'C001']
  const {next, event} = recordOnlineAction(state, {type:'play',handIndex:0}, 7)
  const source = next.players[0].field.find(f => f.cardId === 'C127')
  const additions = event.frames.filter(frame => frame.handAddition)
  assert.equal(additions.length, 1)
  const added = additions[0]
  assert.deepEqual(added.handAddition, { ownerId:'player1', firstSlot:2, count:1, sourceId:source.instanceId })
  assert.ok(!JSON.stringify(added.handAddition).includes('token-musou-no-hitotachi'))
  assert.deepEqual(event.frames[event.frames.indexOf(added) - 1].state.players[0].hand,
    ['token-musou-no-hitotachi','C001'])
  assert.deepEqual(added.state.players[0].hand,
    ['token-musou-no-hitotachi','C001','token-musou-no-hitotachi'])
  assert.deepEqual(next.players[0].deck, state.players[0].deck)
  assert.equal(event.playedCardId, 'C127')
})

test('two generated copies stay grouped and only available hand slots animate', () => {
  for (const filled of [5, 8]) {
    const state = started()
    state.players[0].hand = ['C122',...Array(filled).fill('C001')]
    const {next,event} = recordOnlineAction(state,{type:'play',handIndex:0},8)
    const addition = event.frames.find(frame => frame.handAddition)?.handAddition
    const count = Math.min(9 - filled,2)
    assert.deepEqual(addition,{ownerId:'player1',firstSlot:filled,count})
    assert.deepEqual(next.players[0].hand.slice(filled), Array(count).fill('token-mora'))
  }
})

test('hand addition on a full hand does not produce a visual cue', async () => {
  const { addCardsToHand } = await vite.ssrLoadModule('/src/game/handAddition.ts')
  const state = { ...started(), presentationFrames: [] }
  state.players[0].hand = Array(9).fill('C001')
  assert.equal(addCardsToHand(state,'player1',['token-musou-no-hitotachi'],'ラストワード'),state)
})

test('local play records card-copy cues even when total hand count stays the same', async () => {
  const { beginPresentation, compactPresentationFrames } = await vite.ssrLoadModule('/src/game/presentation.ts')
  const state = started()
  state.players[0].hand = ['C123', 'C001']
  const next = engine.playCard(beginPresentation(state), 'player1', 0, 'hand:1')
  assert.deepEqual(next.players[0].hand, ['C001','C001'])
  assert.deepEqual(compactPresentationFrames(state, next.presentationFrames).find(frame => frame.handAddition)?.handAddition,
    {ownerId:'player1',firstSlot:1,count:1})
})

test('Treasure Hoarder is on the field with unchanged deck and no drawn card during Fanfare', async () => {
  const { beginPresentation, captureFrame, compactPresentationFrames, withoutPresentation } =
    await vite.ssrLoadModule('/src/game/presentation.ts')
  const state = started()
  state.players[0].hand = ['C002','C003']
  state.players[0].deck = ['C001','C001']
  const check = frames => {
    const announce = frames.findIndex(f => /^【発動】.*ファンファーレ/.test(f.label))
    assert.ok(announce >= 0)
    const cue = frames[announce].state.players[0]
    assert.equal(cue.field.at(-1).cardId, 'C002')
    assert.deepEqual(cue.hand, ['C003'])
    assert.equal(cue.deck.length, 2)
    const draw = frames.findIndex(f => f.state.players[0].deck.length === 1)
    assert.ok(draw > announce)
    assert.deepEqual(frames[draw].state.players[0].hand, ['C003','C001'])
  }
  const traced = engine.playCard(beginPresentation(state),'player1',0)
  check(compactPresentationFrames(state,captureFrame(traced,'宝盗団をプレイ').presentationFrames))
  const { next, event } = recordOnlineAction(state,{type:'play',handIndex:0},12)
  check(event.frames)
  assert.deepEqual(withoutPresentation(traced).players[0].hand,next.players[0].hand)
})

test('Last Word announces after destruction and before the replacement enters', () => {
  const state = started()
  const follower = (id, cardId, atk, hp) => ({
    instanceId:id,cardId,attack:atk,health:hp,maxHealth:hp,
    skillUsed:false,burstUsed:false,aura:[],shield:{normal:0,crystallize:0},
    canAttack:true,hasAttacked:false,keywords:[],
  })
  state.players[0].field = [follower('attacker','C003',4,6)]
  state.players[1].field = [follower('target','C004',2,2)]
  const { next,event } = recordOnlineAction(state,{type:'attackFollower',attackerId:'attacker',targetId:'target'},13)
  const announce = event.frames.findIndex(f => /^【発動】.*ラストワード/.test(f.label))
  assert.ok(announce >= 0)
  assert.equal(event.frames[announce].state.players[1].field.length,0)
  const newCard = next.players[1].field[0]
  const arrival = event.frames.findIndex(f => f.state.players[1].field.some(c=>c.instanceId===newCard.instanceId))
  assert.ok(arrival > announce)
  assert.ok(newCard.keywords.includes('no_last_word'))
})

test('elemental burst announces before summoning Storm Eye', () => {
  const state = started()
  state.players[0].hand = ['C125']
  state.players[0].energy = 3
  const onBoard=engine.playCard(state,'player1',0)
  const source=onBoard.players[0].field[0]
  const {next,event}=recordOnlineAction(onBoard,{type:'ability',kind:'burst',followerId:source.instanceId},14)
  const announcement=event.frames.findIndex(f=>/^【発動】.*元素爆発/.test(f.label))
  const summoned=event.frames.findIndex(f=>f.state.players[0].amulets?.some(a=>a.cardId==='token-archon-stormeye'))
  assert.ok(announcement >= 0 && summoned > announcement)
  assert.equal(next.players[0].amulets[0].cardId,'token-archon-stormeye')
  assert.equal(next.players[0].energy,0)
})

test('turn-end damage announces before it hits and before the next turn draw', () => {
  const state = started()
  state.players[0].field = [{
    instanceId:'guoba-test',cardId:'token-guoba',attack:1,health:3,maxHealth:3,
    skillUsed:false,burstUsed:false,aura:[],shield:{normal:0,crystallize:0},
    canAttack:false,hasAttacked:false,keywords:[],
  }]
  const {event}=recordOnlineAction(state,{type:'endTurn'},15)
  const announcement=event.frames.findIndex(f=>/^【発動】.*ターン終了時効果/.test(f.label))
  const hpChange=event.frames.findIndex(f=>f.state.players[1].leaderHealth<20)
  const draw=event.frames.findIndex(f=>f.state.players[1].deck.length < state.players[1].deck.length)
  assert.ok(announcement >= 0 && hpChange > announcement && draw > hpChange)
})
