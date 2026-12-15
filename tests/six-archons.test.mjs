import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const vite = await createServer({
  server: { middlewareMode: true, hmr: false },
  appType: 'custom', logLevel: 'error',
})
after(async () => { await vite.close() })
const engine = await vite.ssrLoadModule('/src/game/engine.ts')
const { getAbilityCostLabel } = await vite.ssrLoadModule('/src/data/cardAbilityText.ts')
const { getCard, getDeckCardPool } = await vite.ssrLoadModule('/src/data/cardRegistry.ts')
const { validateProductionCards } = await vite.ssrLoadModule('/src/data/cardValidation.ts')
const { productionCards } = await vite.ssrLoadModule('/src/data/productionCards.ts')
const { productionTokens } = await vite.ssrLoadModule('/src/data/productionTokens.ts')
const { resolveReactionConsequence } = await vite.ssrLoadModule('/src/game/elemental.ts')

test('ability cost labels distinguish special costs, PP, EN, free and absent abilities', () => {
  assert.equal(getAbilityCostLabel(getCard('C130'), 'burst'), '夜魂値_10')
  assert.match(getCard('C130').description, /【元素爆発：天を焦がす命の太陽】コスト：夜魂値_10/)
  assert.equal(getAbilityCostLabel(getCard('C083'), 'skill'), '手札1枚')
  assert.equal(getAbilityCostLabel(getCard('C130'), 'skill'), 'PP 2')
  assert.equal(getAbilityCostLabel(getCard('C083'), 'burst'), 'EN 3')
  assert.equal(getAbilityCostLabel(getCard('C050'), 'skill'), 'コスト：なし')
  assert.equal(getAbilityCostLabel(getCard('C050'), 'burst'), '—')
})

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

const getFollower = (s, id, side = 0) => s.players[side].field.find(f => f.instanceId === id)
const hasAura = (auras, element) => auras?.some(a => a.element === element)
const nextOwnTurn = s => engine.endTurn(engine.endTurn(s))

test('Raiden retains Electro normal attacks after the burst turn but not the energy bonus', () => {
  const s = game('C127')
  const raiden = follower(s, 0, 'C127')
  s.players[0].energy = 4
  const burst = engine.activateAbility(s, raiden.instanceId, 'burst')
  const firstAttack = engine.attackLeader(burst, raiden.instanceId)
  assert.equal(firstAttack.players[0].energy, 2)
  const next = nextOwnTurn(firstAttack)
  const target = follower(next, 1, 'C001', 8)
  const attacked = engine.attackFollower(next, raiden.instanceId, target.instanceId)
  assert.ok(hasAura(getFollower(attacked, target.instanceId, 1).aura, 'electro'))
  assert.equal(attacked.players[0].energy, 2)
})

test('Raiden leader crest still triggers on attacks by silenced followers', () => {
  const s = game('C127')
  const raiden = follower(s, 0, 'C127')
  const ally = follower(s, 0)
  ally.keywords = ['silenced']
  const target = follower(s, 1, 'C001', 8)
  const active = engine.activateAbility(s, raiden.instanceId, 'skill')
  const attacked = engine.attackFollower(active, ally.instanceId, target.instanceId)
  assert.equal(getFollower(attacked, target.instanceId, 1).health, 8 - ally.attack - 1)
  assert.ok(hasAura(getFollower(attacked, target.instanceId, 1).aura, 'electro'))
  const leader = engine.attackLeader(active, ally.instanceId)
  assert.equal(leader.players[1].leaderHealth, 20 - ally.attack - 1)
})

test('Nahida silence stops Usher’s turn-end ability without affecting a different copy', () => {
  const s = game('C128')
  const ushe = 'token-furina-ushe'
  const target = follower(s, 1, ushe, 2)
  const ally = follower(s, 1, ushe, 2)
  const played = engine.playCard(s, 'player1', 0, target.instanceId)
  assert.ok(getFollower(played, target.instanceId, 1).keywords.includes('silenced'))
  assert.ok(!getFollower(played, ally.instanceId, 1).keywords.includes('silenced'))
  const foeEnd = nextOwnTurn(played)
  const nahida = foeEnd.players[0].field.find(f => f.cardId === 'C128')
  assert.equal(nahida?.health, 1)
})

test('Mavuika skill allows a newly played follower to hit followers but does not block an established leader attack', () => {
  const s = game('C130')
  const played = engine.playCard(s, 'player1', 0)
  const hero = played.players[0].field.find(f => f.cardId === 'C130')
  const skilled = engine.activateAbility(played, hero.instanceId, 'skill')
  assert.equal(engine.attackLeader(skilled, hero.instanceId), skilled)
  const established = nextOwnTurn(skilled)
  established.players[0].pp = 2
  const again = engine.activateAbility(established, hero.instanceId, 'skill')
  const attacked = engine.attackLeader(again, hero.instanceId)
  assert.equal(attacked.players[1].leaderHealth, 11)
})

test('Mavuika revives a destroyed Natlan follower even after it was spent from the graveyard', () => {
  const s = game('C130')
  const fallen = follower(s, 0, 'C073', 1)
  const enemy = follower(s, 1, 'C001', 8)
  let state = engine.attackFollower(s, fallen.instanceId, enemy.instanceId)
  assert.ok(state.players[0].graveyard.includes('C073'))
  const hero = follower(state, 0, 'C130')
  state.players[0].graveyard.push(...Array(9).fill('C001'))
  state = engine.activateAbility(state, hero.instanceId, 'burst')
  assert.deepEqual(state.players[0].graveyard, [])
  state = engine.playCard(state, 'player1', 0)
  assert.equal(state.players[0].field.filter(f => f.cardId === 'C073').length, 1)
})

test('Mavuika does not revive a Natlan card merely discarded into the graveyard', () => {
  const s = game('C130')
  s.players[0].graveyard = ['C073']
  const played = engine.playCard(s, 'player1', 0)
  assert.ok(!played.players[0].field.some(f => f.cardId === 'C073'))
})

test('Venti ignores Guard for allies; Stormeye records Swirl, strikes twice, and expires into graveyard', () => {
  const s = game('C125')
  const venti = follower(s, 0, 'C125')
  const ally = follower(s, 0)
  const enemy = follower(s, 1, 'C001', 15)
  enemy.keywords.push('guard')
  enemy.aura = [{element: 'cryo', duration: 2}]
  s.players[0].energy = 3
  assert.ok(engine.attackLeader(s, ally.instanceId).players[1].leaderHealth < 20)
  const burst = engine.activateAbility(s, venti.instanceId, 'burst')
  const firstEnd = engine.endTurn(burst)
  assert.equal(firstEnd.players[0].amulets[0].recordedElement, 'cryo')
  assert.equal(getFollower(firstEnd, enemy.instanceId, 1).health, 14)
  const firstStart = engine.endTurn(firstEnd)
  assert.equal(firstStart.players[0].amulets[0].turnsRemaining, 1)
  const secondEnd = engine.endTurn(firstStart)
  assert.equal(getFollower(secondEnd, enemy.instanceId, 1).health, 13)
  assert.ok(hasAura(getFollower(secondEnd, enemy.instanceId, 1).aura, 'cryo'))
  const expired = engine.endTurn(secondEnd)
  assert.ok(expired.players[0].graveyard.includes('token-archon-stormeye'))
  assert.equal(expired.players[0].amulets.length, 0)
})

test('Zhongli stone stele hits the whole enemy board twice, then enters graveyard; crest does not', () => {
  const s = game('C126')
  const enemies = [follower(s, 1, 'C001', 10), follower(s, 1, 'C001', 10)]
  const played = engine.playCard(s, 'player1', 0)
  const id = played.players[0].field[0].instanceId
  const used = engine.activateAbility(played, id, 'skill')
  assert.equal(used.players[0].amulets[0].turnsRemaining, 2)
  const firstEnd = engine.endTurn(used)
  assert.equal(firstEnd.players[0].hand.length, 2)
  assert.equal(firstEnd.players[0].crests.length, 0)
  assert.deepEqual(firstEnd.players[0].graveyard, [])
  const expired = engine.endTurn(nextOwnTurn(firstEnd))
  for (const {instanceId} of enemies) assert.equal(getFollower(expired, instanceId, 1).health, 8)
  assert.deepEqual(expired.players[0].graveyard, ['token-archon-stone-stele'])
})

test('Raiden spell does not damage the enemy leader when its target survives', () => {
  const s = game('token-musou-no-hitotachi')
  const target = follower(s, 1, 'C001', 6)
  const cast = engine.playCard(s, 'player1', 0, target.instanceId)
  assert.equal(getFollower(cast, target.instanceId, 1).health, 1)
  assert.equal(cast.players[1].leaderHealth, 20)
})

test('Furina companion attacks use Hydro and Chevalmarin can attack exactly twice on summon turn', () => {
  const s = engine.playCard(game('C129'), 'player1', 0)
  const furina = s.players[0].field[0]
  const originalRandom = Math.random
  try {
    for (const [random, token] of [[0.5, 'token-furina-chevalmarin'], [0.99, 'token-furina-crabaletta']]) {
      Math.random = () => random
      const summoned = engine.activateAbility(s, furina.instanceId, 'skill', 'mode:ousia')
      const pet = summoned.players[0].field.find(f => f.cardId === token)
      const cheval = token.endsWith('chevalmarin')
      const ready = cheval ? summoned : nextOwnTurn(summoned)
      if (!cheval) assert.equal(engine.attackLeader(summoned, pet.instanceId), summoned)
      const attacked = engine.attackLeader(ready, pet.instanceId)
      assert.ok(hasAura(attacked.players[1].leaderAura, 'hydro'))
      if (cheval) {
        const twice = engine.attackLeader(attacked, pet.instanceId)
        assert.equal(twice.players[1].leaderHealth, 18)
        assert.equal(engine.attackLeader(twice, pet.instanceId), twice)
      }
    }
  } finally { Math.random = originalRandom }
})

test('Furina Pneuma heals allies and leader; Carnival buffs allies when leader heals', () => {
  const s = game('C129')
  const furina = follower(s, 0, 'C129', 3)
  const ally = follower(s, 0, 'C001', 5)
  ally.health = 4
  s.players[0].energy = 3
  s.players[0].leaderHealth = 19
  const carnival = engine.activateAbility(s, furina.instanceId, 'burst')
  const salon = engine.activateAbility(carnival, furina.instanceId, 'skill', 'mode:pneuma')
  const ended = engine.endTurn(salon)
  assert.equal(ended.players[0].leaderHealth, 20)
  assert.equal(getFollower(ended, ally.instanceId).health, 5)
  assert.equal(getFollower(ended, ally.instanceId).attack, ally.attack + 1)
})

test('Zhongli petrification blocks attacks, not abilities, for only the next enemy turn', () => {
  const s = game('C126')
  const zhongli = follower(s, 0, 'C126')
  const enemy = follower(s, 1, 'C125', 8)
  s.players[0].energy = 4
  s.players[1].maxPp = 9
  const burst = engine.activateAbility(s, zhongli.instanceId, 'burst')
  assert.equal(getFollower(burst, enemy.instanceId, 1).health, 5)
  const next = engine.endTurn(burst)
  assert.equal(engine.attackLeader(next, enemy.instanceId), next)
  assert.equal(engine.canUseAbility(next, enemy.instanceId, 'skill'), true)
  const later = nextOwnTurn(next)
  assert.ok(engine.attackLeader(later, enemy.instanceId).players[0].leaderHealth < 20)
})

test('Nahida domain applies Pyro damage, Hydro duration and Electro trigger count', () => {
  const s = game('C128')
  const nahida = follower(s, 0, 'C128')
  const enemy = follower(s, 1, 'C001', 15)
  s.players[0].deck = ['C017', 'C035', 'C057']
  assert.deepEqual(s.players[0].deck.map(id => engine.getCard(id).element), ['pyro', 'hydro', 'electro'])
  s.players[0].energy = 3
  const skill = engine.activateAbility(s, nahida.instanceId, 'skill')
  const burst = engine.activateAbility(skill, nahida.instanceId, 'burst')
  assert.deepEqual(burst.players[0].crests.map(c => c.turnsRemaining), [3, 3])
  let reacted = burst
  for (let i = 0; i < 3; i++) reacted = resolveReactionConsequence(reacted, 1, enemy.instanceId, 'melt', undefined, 0)
  assert.equal(getFollower(reacted, enemy.instanceId, 1).health, 10)
})

test('Furina Last Word resummons once with the God trait removed', () => {
  const s = game('C129')
  const furina = follower(s, 0, 'C129', 3)
  const enemy = follower(s, 1, 'C001', 10)
  enemy.attack = 3
  const battle = engine.attackFollower(s, furina.instanceId, enemy.instanceId)
  const revived = battle.players[0].field.find(f => f.cardId === 'C129')
  assert.notEqual(revived.instanceId, furina.instanceId)
  assert.ok(revived.keywords.includes('no_god_trait'))
  const enemyTurn = engine.endTurn(battle)
  const again = engine.attackFollower(enemyTurn, enemy.instanceId, revived.instanceId)
  assert.equal(again.players[0].field.some(f => f.cardId === 'C129'), false)
})
