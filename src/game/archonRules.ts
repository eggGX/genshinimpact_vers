import type { ElementType, Follower, GameState, Player } from './types'
import { resolveElementalDamage, resolveReactionConsequence, resolveLeaderElementalHit } from './elemental'
import { addLeaderShield, healLeader } from './leaderShield'
import { grantUniqueCrest } from './crestUtils'
import { createSummonedFollower } from './neutralRules'
import { getCard } from '../data/cardRegistry'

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
export function archonPlay(state: GameState, ownerId: string, cardId: string, targetId?: string): GameState {
  const index = state.players.findIndex(player => player.id === ownerId)
  if (index < 0 || state.winnerId !== null) return state
  if (cardId === 'C126') return addCrest(state, index, 'archon-zhongli', -1)
  if (cardId === 'C128') {
    const owner = state.players[index]
    if (owner.deck.length === 0) return { ...state, winnerId: state.players[1-index].id }
    let result = update(state, index, p => ({ ...p,
      deck: p.deck.slice(1), hand: p.hand.length >= 9 ? p.hand : [...p.hand, p.deck[0]],
    }))
    if (targetId) result = update(result, 1-index, p => ({ ...p,
      field: p.field.map(f => f.instanceId !== targetId ? f : ({ ...f,
        keywords: [...f.keywords.filter(k => k === 'frozen' ||
          k.startsWith('burning:') || k === 'superconduct' || k.startsWith('quicken:')), 'silenced'],
      })),
    }))
    return result
  }
  if (cardId === 'C130') {
    const eligible = state.players[index].graveyard.filter(id =>
      getCard(id)?.type === 'follower' && getCard(id)?.region?.includes('ナタ'))
    if (!eligible.length || state.players[index].field.length + (state.players[index].amulets?.length ?? 0) >= 5) return state
    const revivedId = eligible[Math.floor(Math.random() * eligible.length)]
    return update(state, index, player => ({
      ...player, field: [...player.field, createSummonedFollower(revivedId)],
    }))
  }
  if (cardId === 'C127') {
    return update(state, index, player => ({
      ...player, hand: player.hand.length >= 9
        ? player.hand : [...player.hand, 'token-musou-no-hitotachi'],
    }))
  }
  return state
}
export function archonSkill(
  state: GameState, ownerId: string, cardId: string, followerId: string,
  deaths: DeathResolver, targetId?: string
): GameState {
  const index = state.players.findIndex(player => player.id === ownerId)
  if (index < 0 || state.winnerId !== null) return state
  if (cardId === 'C125') return hitAll(state, index, 1, 'anemo', deaths).state
  if (cardId === 'C129') {
    if (targetId === 'mode:pneuma') return addCrest(state, index, 'archon-furina-salon', 2)
    if (targetId !== 'mode:ousia') return state
    const result = deaths(resolveLeaderElementalHit(state, index, 1, undefined, index))
    if (result.winnerId !== null) return result
    const tokens = ['token-furina-ushe','token-furina-chevalmarin','token-furina-crabaletta']
    const token = tokens[Math.floor(Math.random()*tokens.length)]
    return update(result, index, p => p.field.length + (p.amulets?.length ?? 0) >= 5
      ? p : { ...p, field: [...p.field, createSummonedFollower(token)] })
  }
  if (cardId === 'C128') {
    const result = hitAll(state, index, 1, 'dendro', deaths).state
    return addCrest(result, index, 'archon-nahida-mark', 2)
  }
  if (cardId === 'C126') {
    const shielded = update(state, index, player => addLeaderShield(player, 2))
    return addAmulet(shielded, index, 'token-archon-stone-stele', 3)
  }
  if (cardId === 'C127') {
    const result = update(state, index, player => ({ ...player, energy: Math.min(5, player.energy + 1) }))
    return addCrest(result, index, 'archon-raiden-eye', 2)
  }
  if (cardId === 'C130') {
    const buffed = update(state, index, owner => ({ ...owner,
      field: owner.field.map(f => f.instanceId !== followerId ? f : ({
        ...f, attack: f.attack + 2,
        keywords: [...f.keywords, 'rush', 'rush_only', 'normal_attack_pyro', 'archon-mavuika-skill'],
        canAttack: true,
      })),
    }))
    return addCrest(buffed, index, 'archon-mavuika-crest', 2)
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
  if (cardId === 'C129') return addCrest(state, index, 'archon-furina-carnival', 2)
  if (cardId === 'C128') {
    const elements = state.players[index].deck.map(id => getCard(id)?.element)
    const boons: ElementType[] = (['pyro','hydro','electro'] as ElementType[])
      .filter(element => elements.includes(element))
    let result = update(state, index, p => ({ ...p, crests: grantUniqueCrest(p, {
      id: 'archon-nahida-domain', turnsRemaining: boons.includes('hydro') ? 3 : 2,
      usedElements: boons,
    }) }))
    if (boons.includes('hydro')) result = update(result, index, p => ({ ...p,
      crests: (p.crests ?? []).map(c => c.id === 'archon-nahida-mark'
        ? { ...c, turnsRemaining: c.turnsRemaining + 1 } : c),
    }))
    return result
  }
  if (cardId === 'C126') {
    const result = hitAll(state, index, 3, 'geo', deaths).state
    return update(result, 1 - index, player => ({
      ...player, field: player.field.map(f => f.health > 0 && !f.keywords.includes('petrified')
        ? { ...f, keywords: [...f.keywords, 'petrified'] } : f),
    }))
  }
  if (cardId === 'C130') {
    const result = hitAll(state, index, 4, 'pyro', deaths).state
    return update(result, index, owner => ({ ...owner,
      field: owner.field.map(f => f.instanceId !== followerId ? f : ({
        ...f, attack: f.attack + 3,
        canAttack: true,
        keywords: [...f.keywords, 'storm', 'normal_attack_pyro', 'archon-mavuika-burst'],
      })),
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
  // Geo stele acts as a 3-turn countdown Geo construct.
  for (const steleId of (state.players[index].amulets ?? []).filter(a =>
    a.cardId === 'token-archon-stone-stele').map(a => a.instanceId)) {
    if (result.winnerId !== null) break
    if (!result.players[index].amulets?.some(a => a.instanceId === steleId)) continue
    const candidates = result.players[1 - index].field.filter(f => f.health > 0)
    if (!candidates.length) continue
    const victim = candidates[Math.floor(Math.random() * candidates.length)]
    result = hitFollower(result, 1 - index, victim.instanceId, 1, 'geo', index, deaths).state
  }
  for (const crest of (state.players[index].crests ?? []).filter(c => c.id === 'archon-mavuika-crest')) {
    if (result.winnerId !== null) break
    if (!(result.players[index].crests ?? []).some(c => c === crest || c.id === crest.id)) continue
    const candidates = result.players[1 - index].field.filter(f => f.health > 0)
    if (!candidates.length) continue
    const victim = candidates[Math.floor(Math.random() * candidates.length)]
    result = hitFollower(result, 1 - index, victim.instanceId, 3, 'pyro', index, deaths).state
  }
  // Furina Pneuma heals the friendly board and the leader each owner turn end.
  for (const crest of (state.players[index].crests ?? []).filter(c => c.id === 'archon-furina-salon')) {
    if (result.winnerId !== null) break
    if (!result.players[index].crests?.some(c => c.id === crest.id)) continue
    result = update(result, index, p => {
      const healed = healLeader(p, 1)
      return { ...healed,
        field: healed.field.map(f => f.health > 0
          ? { ...f, health: Math.min(f.maxHealth, f.health + 1) } : f),
      }
    })
  }
  // Ushers attack once at their owner's turn end.
  for (const tokenId of (state.players[index].field ?? []).filter(f =>
    f.cardId === 'token-furina-ushe' && f.health > 0).map(f => f.instanceId)) {
    if (result.winnerId !== null) break
    if (!result.players[index].field.some(f => f.instanceId === tokenId && f.health > 0)) continue
    const foes = result.players[1-index].field.filter(f => f.health > 0)
    if (!foes.length) continue
    const chosen = foes[Math.floor(Math.random()*foes.length)]
    result = hitFollower(result, 1-index, chosen.instanceId, 1, 'hydro', index, deaths).state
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
    ...p, field: p.field.map(f => {
      if (f.cardId === 'C127' && f.keywords.includes('archon-raiden-energy')) {
        return { ...f, keywords: f.keywords.filter(k => k !== 'archon-raiden-energy' && k !== 'normal_attack_electro') }
      }
      if (f.cardId === 'C130' && f.keywords.some(k => k.startsWith('archon-mavuika-'))) {
        const skill = f.keywords.includes('archon-mavuika-skill')
        const burst = f.keywords.includes('archon-mavuika-burst')
        return { ...f, attack: Math.max(0, f.attack - (skill ? 2 : 0) - (burst ? 3 : 0)),
          keywords: f.keywords.filter(k => !k.startsWith('archon-mavuika-') &&
            k !== 'normal_attack_pyro' && k !== 'storm' && k !== 'rush' && k !== 'rush_only') }
      }
      return f
    }),
  }))
}

/** Nahida's mark reacts on the opposing side once per turn (twice with Electro domain).
 * Mark the trigger before applying Dendro to avoid recursive reactions. */
export function archonReaction(state: GameState, affectedOwnerIndex: number, reaction: string | null): GameState {
  if (!reaction || state.winnerId !== null) return state
  const index = 1 - affectedOwnerIndex
  const player = state.players[index]
  const mark = player.crests?.find(c => c.id === 'archon-nahida-mark')
  if (!mark) return state
  const domain = player.crests?.find(c => c.id === 'archon-nahida-domain')
  const limit = domain?.usedElements.includes('electro') ? 2 : 1
  const count = mark.lastTriggeredTurn === state.turn ? (mark.triggerCountThisTurn ?? 0) : 0
  if (count >= limit) return state
  let result = update(state, index, owner => ({
    ...owner, crests: (owner.crests ?? []).map(c => c.id === 'archon-nahida-mark'
      ? { ...c, lastTriggeredTurn: state.turn, triggerCountThisTurn: count + 1 } : c),
  }))
  result = hitAll(result, index, domain?.usedElements.includes('pyro') ? 2 : 1,
    'dendro', s => s).state
  return result
}

/** Raiden's ten-PP spell: defeat its selected follower to trigger leader damage. */
export function archonSpell(
  state: GameState, ownerId: string, cardId: string, targetId: string | undefined,
  deaths: DeathResolver
): GameState {
  if (cardId !== 'token-musou-no-hitotachi' || !targetId) return state
  const index = state.players.findIndex(p => p.id === ownerId)
  if (index < 0 || state.winnerId !== null) return state
  const original = state.players[1-index].field.find(f => f.instanceId === targetId && f.health > 0)
  if (!original) return state
  const hit = resolveElementalDamage(original, 5, 'electro')
  let result = update(state, 1-index, p => ({
    ...p, field: p.field.map(f => f.instanceId === targetId ? hit.follower : f),
  }))
  result = deaths(resolveReactionConsequence(result, 1-index, targetId,
    hit.reaction, hit.reactedElement, index))
  if (hit.follower.health <= 0 && result.winnerId === null) {
    result = deaths(resolveLeaderElementalHit(result, 1-index, 10, 'electro', index))
  }
  return result
}
/** Furina's Last Word summons a copy without its Last Word or the God trait. */
export function archonDestroy(state: GameState, ownerId: string, source: Follower): GameState {
  if (source.cardId !== 'C129' || source.keywords.includes('archon-furina-reborn')) return state
  const index = state.players.findIndex(p => p.id === ownerId)
  if (index < 0 || state.winnerId !== null) return state
  return update(state, index, owner => owner.field.length + (owner.amulets?.length ?? 0) >= 5
    ? owner : { ...owner, field: [...owner.field,
      createSummonedFollower('C129', ['archon-furina-reborn', 'no_god_trait'])] })
}
