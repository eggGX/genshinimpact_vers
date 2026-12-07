import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const vite = await createServer({
  server: { middlewareMode: true, hmr: false },
  appType: 'custom', logLevel: 'error',
})
after(async () => { await vite.close() })
const engine = await vite.ssrLoadModule('/src/game/engine.ts')
const { getDeckCardPool } = await vite.ssrLoadModule('/src/data/cardRegistry.ts')
const { validateProductionCards } = await vite.ssrLoadModule('/src/data/cardValidation.ts')
const { productionCards } = await vite.ssrLoadModule('/src/data/productionCards.ts')
const { productionTokens } = await vite.ssrLoadModule('/src/data/productionTokens.ts')
const { resolveReactionConsequence } = await vite.ssrLoadModule('/src/game/elemental.ts')

function game(cardId, pp = 10) {
  const s = engine.createInitialGameState()
  s.phase = 'main'
  s.currentPlayerId = 'player1'
  s.players[0].hand = [cardId]
  s.players[0].pp = pp
  s.players[0].deck = Array(30).fill('C001')
  s.players[1].deck = Array(30).fill('C001')
  return s
}
function follower(s, side, cardId = 'C001', health = 5) {
  const c = engine.getCard(cardId)
  const f = {
    instanceId: `archon-test-${side}-${s.players[side].field.length}`,
    cardId, attack: c?.attack ?? 2, health, maxHealth: health,
    skillUsed: false, burstUsed: false, aura: [], shield: { normal: 0, crystallize: 0 },
    canAttack: true, hasAttacked: false, keywords: [...(c?.keywords ?? [])],
  }
  s.players[side].field.push(f)
  return f
}
test('six Archons, Raiden token, and Furina companions are registered and playable', () => {
  assert.equal(productionCards.length, 130)
  assert.equal(productionTokens.length, 32)
  assert.equal(validateProductionCards(productionCards).ready, true)
  for (const id of ['C125','C126','C127','C128','C129','C130']) {
    assert.equal(engine.getCard(id)?.implementationStatus,'playable')
    assert.equal(getDeckCardPool().some(c => c.id === id),true)
  }
  assert.equal(engine.getCard('token-musou-no-hitotachi').cost,10)
})
test('Venti skill deals Anemo 1 across opponent followers', () => {
  const s = game('C125')
  const a = follower(s, 1, 'C001', 5)
  const b = follower(s, 1, 'C001', 5)
  const played = engine.playCard(s,'player1',0)
  const venti = played.players[0].field.find(f => f.cardId === 'C125')
  const used = engine.activateAbility(played,venti.instanceId,'skill')
  assert.equal(used.players[1].field.find(f=>f.instanceId===a.instanceId).health,4)
  assert.equal(used.players[1].field.find(f=>f.instanceId===b.instanceId).health,4)
})
test('Zhongli fanfare crest is permanent; skill grants shield and stele', () => {
  const s=engine.playCard(game('C126'),'player1',0)
  assert.equal(s.players[0].crests.some(c=>c.id==='archon-zhongli'&&c.turnsRemaining===-1),true)
  const hero=s.players[0].field.find(f=>f.cardId==='C126')
  const used=engine.activateAbility(s,hero.instanceId,'skill')
  assert.equal(used.players[0].leaderShield.normal,2)
  assert.equal(used.players[0].amulets.some(a=>a.cardId==='token-archon-stone-stele'),true)
})
test('Raiden fanfare creates 10-PP spell, which only hits leader after lethal', () => {
  const s=engine.playCard(game('C127'),'player1',0)
  assert.equal(s.players[0].hand.includes('token-musou-no-hitotachi'),true)
  const target=follower(s,1,'C001',4)
  s.players[0].pp=10
  const after=engine.playCard(s,'player1',s.players[0].hand.indexOf('token-musou-no-hitotachi'),target.instanceId)
  assert.equal(after.players[1].field.some(f=>f.instanceId===target.instanceId),false)
  assert.ok(after.players[1].leaderHealth <= 10)
})
test('Nahida skill gives mark, then a reaction on enemy side triggers damage', () => {
  const s=game('C128')
  const target=follower(s,1,'C001',7)
  const played=engine.playCard(s,'player1',0,target.instanceId)
  const nahida=played.players[0].field.find(f=>f.cardId==='C128')
  const used=engine.activateAbility(played,nahida.instanceId,'skill')
  assert.equal(used.players[0].crests.some(c=>c.id==='archon-nahida-mark'),true)
  const after=resolveReactionConsequence(used,1,target.instanceId,'melt',undefined,0)
  assert.ok(after.players[1].field.find(f=>f.instanceId===target.instanceId).health <
    used.players[1].field.find(f=>f.instanceId===target.instanceId).health)
})
test('Furina Ousia summons one of three known hydro companions', () => {
  const s=engine.playCard(game('C129'),'player1',0)
  const furina=s.players[0].field.find(f=>f.cardId==='C129')
  const next=engine.activateAbility(s,furina.instanceId,'skill','mode:ousia')
  assert.equal(next.players[0].leaderHealth,19)
  assert.equal(next.players[0].field.length,2)
  assert.ok(['token-furina-ushe','token-furina-chevalmarin','token-furina-crabaletta']
    .includes(next.players[0].field[1].cardId))
})
test('Mavuika uses ten graveyard cards for burst instead of shared energy', () => {
  const s=game('C130')
  s.players[0].graveyard=Array(10).fill('C001')
  const played=engine.playCard(s,'player1',0)
  const hero=played.players[0].field.find(f=>f.cardId==='C130')
  assert.equal(engine.canUseAbility(played,hero.instanceId,'burst'),true)
  const used=engine.activateAbility(played,hero.instanceId,'burst')
  assert.equal(used.players[0].graveyard.length,0)
  assert.equal(used.players[0].field.find(f=>f.instanceId===hero.instanceId).attack,8)
})
test('Mavuika keeps the skill attack buff but loses the temporary burst buff and keywords', () => {
  const s = game('C130')
  const played = engine.playCard(s, 'player1', 0)
  const id = played.players[0].field.find(f => f.cardId === 'C130').instanceId
  const get = state => state.players[0].field.find(f => f.instanceId === id)
  const skilled = engine.activateAbility(played, id, 'skill')
  assert.equal(get(skilled).attack, 7)
  assert.equal(get(skilled).keywords.includes('normal_attack_pyro'), true)
  const opponentTurn = engine.endTurn(skilled)
  assert.equal(get(opponentTurn).attack, 7)
  assert.equal(get(opponentTurn).keywords.includes('rush'), false)
  assert.equal(get(opponentTurn).keywords.includes('normal_attack_pyro'), false)

  const next = engine.endTurn(opponentTurn)
  next.players[0].pp = 10
  next.players[0].graveyard = Array(10).fill('C001')
  const burst = engine.activateAbility(next, id, 'burst')
  assert.equal(get(burst).attack, 10)
  assert.equal(get(burst).keywords.includes('storm'), true)
  const afterBurst = engine.endTurn(burst)
  assert.equal(get(afterBurst).attack, 7)
  assert.equal(get(afterBurst).keywords.includes('storm'), false)
  assert.equal(get(afterBurst).keywords.includes('normal_attack_pyro'), false)
})
