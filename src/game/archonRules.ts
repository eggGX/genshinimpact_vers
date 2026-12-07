import type { ElementType, GameState, Player } from './types'
import { resolveElementalDamage, resolveReactionConsequence, resolveLeaderElementalHit } from './elemental'
import { addLeaderShield } from './leaderShield'
import { grantUniqueCrest } from './crestUtils'

type DeathResolver = (state: GameState) => GameState
let nextArchonAmulet = 1

function update(state: GameState, index: number, change: (player: Player) => Player): GameState {
  const players = [...state.players] as [Player, Player]
  players[index] = change(players[index])
  return { ...state, players }
}
function addCrest(state: GameState, index: number, id: string, turnsRemaining: number): GameState {
  return update(state, index, owner => ({
    ...owner, crests: grantUniqueCrest(owner, { id, turnsRemaining, usedElements: [] }),
  }))
}
function addAmulet(state: GameState, index: number, cardId: string, turnsRemaining: number): GameState {
  return update(state, index, owner => owner.field.length + (owner.amulets?.length ?? 0) >= 5
    ? owner : { ...owner, amulets: [...(owner.amulets ?? []),
      { instanceId: `archon-amulet-${nextArchonAmulet++}`, cardId, turnsRemaining }] })
}
function hitFollower(
  state: GameState, targetOwner: number, targetId: string,
  damage: number, element: ElementType, sourceOwner: number, deaths: DeathResolver
): { state: GameState; swirl: ElementType | undefined } {
  const follower = state.players[targetOwner].field.find(f => f.instanceId === targetId && f.health > 0)
  if (!follower) return { state, swirl: undefined }
  const hit = resolveElementalDamage(follower, damage, element)
  const changed = update(state, targetOwner, player => ({
    ...player, field: player.field.map(f => f.instanceId === targetId ? hit.follower : f),
  }))
  const reacted = resolveReactionConsequence(changed, targetOwner, targetId, hit.reaction,
    hit.reactedElement, sourceOwner)
  return { state: deaths(reacted), swirl: hit.reaction === 'swirl' ? hit.reactedElement : undefined }
}
function hitAll(state: GameState, ownerIndex: number, damage: number,
  element: ElementType, deaths: DeathResolver): { state: GameState; swirl: ElementType | undefined } {
  const ids = state.players[1 - ownerIndex].field.filter(f => f.health > 0).map(f => f.instanceId)
  let result = state
  let swirl: ElementType | undefined
  for (const id of ids) {
    if (result.winnerId !== null) break
    const hit = hitFollower(result, 1 - ownerIndex, id, damage, element, ownerIndex, deaths)
    result = hit.state
    if (!swirl && hit.swirl) swirl = hit.swirl
  }
  return { state: result, swirl }
}

/** Only Archons with implemented ability handlers are activated here. */
export function archonPlay(state: GameState, ownerId: string, cardId: string): GameState {
  const index = state.players.findIndex(player => player.id === ownerId)
  if (index < 0 || state.winnerId !== null) return state
  if (cardId === 'C126') return addCrest(state, index, 'archon-zhongli', -1)
  if (cardId === 'C127') {
    return update(state, index, player => ({
      ...player, hand: player.hand.length >= 9
        ? player.hand : [...player.hand, 'token-musou-no-hitotachi'],
    }))
  }
  return state
}
export function archonSkill(
  state: GameState, ownerId: string, cardId: string, _followerId: string,
  deaths: DeathResolver
): GameState {
  const index = state.players.findIndex(player => player.id === ownerId)
  if (index < 0 || state.winnerId !== null) return state
  if (cardId === 'C125') return hitAll(state, index, 1, 'anemo', deaths).state
  if (cardId === 'C126') {
    const shielded = update(state, index, player => addLeaderShield(player, 2))
    return addAmulet(shielded, index, 'token-archon-stone-stele', 3)
  }
  if (cardId === 'C127') {
    const result = update(state, index, player => ({ ...player, energy: Math.min(5, player.energy + 1) }))
    return addCrest(result, index, 'archon-raiden-eye', 2)
  }
  return state
}
export function archonBurst(
  state: GameState, ownerId: string, cardId: string, followerId: string,
  deaths: DeathResolver
): GameState {
  const index = state.players.findIndex(player => player.id === ownerId)
  if (index < 0 || state.winnerId !== null) return state
  if (cardId === 'C125') return addAmulet(state, index, 'token-archon-stormeye', 2)
  if (cardId === 'C126') {
    const result = hitAll(state, index, 3, 'geo', deaths).state
    return update(result, 1 - index, player => ({
      ...player, field: player.field.map(f => f.health > 0 && !f.keywords.includes('frozen')
        ? { ...f, keywords: [...f.keywords, 'frozen'] } : f),
    }))
  }
  if (cardId === 'C127') {
    const result = hitAll(state, index, 2, 'electro', deaths).state
    return update(result, index, player => ({
      ...player, field: player.field.map(f => f.instanceId === followerId
        ? { ...f, keywords: [...f.keywords.filter(k => !k.startsWith('normal_attack_')),
            'normal_attack_electro', 'archon-raiden-energy'] } : f),
    }))
  }
  return state
}

/** Turn-end abilities remain at turn end. Countdown is managed by engine at turn start. */
export function archonTurnEnd(state: GameState, ownerId: string, deaths: DeathResolver): GameState {
  const index = state.players.findIndex(player => player.id === ownerId)
  if (index < 0) return state
  let result = state
  const amuletIds = (state.players[index].amulets ?? [])
    .filter(a => a.cardId === 'token-archon-stormeye').map(a => a.instanceId)
  for (const id of amuletIds) {
    if (result.winnerId !== null) break
    const eye = result.players[index].amulets?.find(a => a.instanceId === id)
    if (!eye) continue
    const element = eye.recordedElement ?? 'anemo'
    const outcome = hitAll(result, index, 1, element, deaths)
    result = outcome.state
    if (!eye.recordedElement && outcome.swirl && ['pyro', 'hydro', 'cryo', 'electro'].includes(outcome.swirl)) {
      result = update(result, index, owner => ({
        ...owner, amulets: (owner.amulets ?? []).map(a => a.instanceId === id
          ? { ...a, recordedElement: outcome.swirl } : a),
      }))
    }
  }
  if (result.winnerId !== null) return result
  if ((result.players[index].crests ?? []).some(c => c.id === 'archon-zhongli') &&
      result.players[index].hand.length <= 2) {
    result = update(result, index, player => ({
      ...player, crests: (player.crests ?? []).filter(c => c.id !== 'archon-zhongli'),
    }))
    for (let n = 0; n < 2; n++) {
      if (result.winnerId !== null) break
      const player = result.players[index]
      if (player.deck.length === 0) {
        result = { ...result, winnerId: result.players[1 - index].id }
        break
      }
      result = update(result, index, p => ({
        ...p, deck: p.deck.slice(1),
        hand: p.hand.length >= 9 ? p.hand : [...p.hand, p.deck[0]],
      }))
    }
  }
  return result
}
/** Attack-related effects are resolved before the ordinary combat hit. */
export function archonAttack(
  state: GameState, ownerId: string, attackerId: string, targetId: string | undefined,
  deaths: DeathResolver
): GameState {
  const index = state.players.findIndex(p => p.id === ownerId)
  if (index < 0 || state.winnerId !== null) return state
  let result = state
  const attacking = result.players[index].field.find(f => f.instanceId === attackerId)
  if (!attacking) return state
  if ((result.players[index].crests ?? []).some(c => c.id === 'archon-raiden-eye')) {
    if (targetId) {
      result = hitFollower(result, 1 - index, targetId, 1, 'electro', index, deaths).state
    } else {
      result = deaths(resolveLeaderElementalHit(result, 1 - index, 1, 'electro', index))
    }
  }
  if (attacking.keywords.includes('archon-raiden-energy') && result.winnerId === null) {
    result = update(result, index, player => ({ ...player, energy: Math.min(5, player.energy + 2) }))
  }
  return result
}
export function archonIgnoreGuard(owner: Player): boolean {
  return owner.field.some(f => f.cardId === 'C125' && f.health > 0 && !f.keywords.includes('silenced'))
}
export function resetArchonTurnBuffs(state: GameState, ownerId: string): GameState {
  const index = state.players.findIndex(p => p.id === ownerId)
  if (index < 0) return state
  return update(state, index, p => ({
    ...p, field: p.field.map(f => f.cardId === 'C127' && f.keywords.includes('archon-raiden-energy')
      ? { ...f, keywords: f.keywords.filter(k => k !== 'archon-raiden-energy' && k !== 'normal_attack_electro') }
      : f),
  }))
}
