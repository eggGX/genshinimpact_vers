
import type {
  Card,
  Follower,
  GameState,
  Player,
} from './types'
import { getCard, getDeckCardPool } from '../data/cardRegistry'
import { validateDeck, type DeckDefinition } from '../data/deckRules'
import { resolveEffects } from './effects'
import { announceAbility, captureFrame } from './presentation'
import { resolveHydroSpell, resolveHydroTurnEnd, resolveHydroAttack, grantRaincutter, raincutterAttackFollower, raincutterAttackLeader } from './hydroRules'
import { resolveCryoPlay, resolveCryoTurnEnd } from './cryoRules'
import { electroDestroy, electroSpell, electroPlay, electroTurnEnd, electroAttack } from './electroRules'
import { resolveAnemoAmuletPlay, resolveAnemoAmuletsTurnEnd, resolveAnemoDestroy, resolveAnemoAttack, resolveAnemoPlay, resolveAnemoSkill } from './anemoRules'
import { geoAmuletPlay, geoAmuletsTurnEnd, geoPlay, geoSkill, geoAttack, geoEngage, geoSpell, geoBurst, geoTurnEnd, geoSweepAttack, geoNaviaSkill, geoNaviaBurst, geoNaviaCrestsTurnEnd, geoChioriBurst } from './geoRules'
import { advancedAnemoSpell, advancedAnemoAmuletPlay, advancedAnemoPlay, advancedAnemoSkill, advancedAnemoBurst, advancedAnemoTurnEnd, advancedAnemoBothTurnEnd, advancedAnemoAmuletsTurnEnd, advancedAnemoAttack, advancedAnemoAttackAfter, resetAnemoTurnStatuses, catBoxEngage } from './anemoAdvancedRules'
import { advancedElectroSpell, advancedElectroPlay, advancedElectroSkill, advancedElectroBurst, advancedElectroTurnEnd, electroAmuletsTurnEnd, advancedElectroAttack, advancedElectroAttackAfter } from './electroAdvancedRules'
import { cryoPlay, cryoSpell, cryoSkill, cryoBurst, cryoTurnEnd, cryoCrestsEnd, cryoDestroy, cryoAttack, resolveKresnikFurnacePlay, resolveKresnikFurnaceTurnEnd } from './cryoAdvancedRules'

import { dendroSpell, dendroDestroy, dendroAmuletPlay, dendroAmuletsTurnEnd, dendroSilverSpell, dendroTokenTurnEnd, dendroColleiAmberTurnEnd, dendroPlay, dendroAttack, dendroGoldPlay, dendroGoldSkill, dendroGoldTurnEnd, dendroLegendarySkill, dendroLegendaryBurst, dendroLegendaryAttack, dendroLumidouceTurnEnd } from './dendroRules'
import { resolveHydroAdvancedPlay, resolveHydroAdvancedSkill, resolveHydroAdvancedBurst, resolveHydroAdvancedTurnEnd, resolveHydroPermanentsTurnEnd, resolveHydroAdvancedDestroy, resolveHydroAdvancedAttack, resolveCardinalPlay, resolveCardinalTurnStart, resolveNilouPlay, resolveNilouSkill, resolveNilouBurst, resolveNilouEngage, resolveBountifulCoreDestroy } from './hydroAdvancedRules'
import { resolveDilucSkill, resolveDilucBurst, transformLyney, resolveLegendaryAttack, effectiveAttack, resolveLegendaryTurnStart } from './pyroLegendaryRules'
import { resolvePyroDestroy, resolvePyroSpell, resolvePyroAmuletPlay, resolvePyroTurnEnd, resolvePyroAttackAfter, resolvePyroGoldPlay, resolvePyroGoldSkill, resolvePyroGoldTurnEnd } from './pyroRules'
import { applyNeutralAttackBuff, isGuarded, resolveNeutralDestroy, resolveNeutralPlay, resolveNeutralTurnEnd, resolveGrantedRevival } from './neutralRules'
import { absorbDamage, restoreInherentAura, resolveElementalDamage, resolveReactionConsequence, resolveLeaderElementalHit } from './elemental'
import { archonPlay, archonSkill, archonBurst, archonTurnEnd, archonAttack, archonIgnoreGuard, resetArchonTurnBuffs, archonSpell, archonDestroy } from './archonRules'

/** Resolve temporary elemental infusions before the card's printed normal attack element. */
function normalAttackElement(follower: Follower) {
  if (follower.keywords.includes('silenced')) return undefined
  const infusion = (['anemo', 'electro', 'cryo', 'hydro', 'pyro', 'geo'] as const)
    .find(element => follower.keywords.includes(`normal_attack_${element}`))
  return infusion ?? getCard(follower.cardId)?.normalAttackElement
}

const deckCards = getDeckCardPool()

const DECK_SIZE = 40
const INITIAL_HAND_SIZE = 4
const MAX_HAND_SIZE = 9
const MAX_FIELD_SIZE = 5
const MAX_PP = 10

let nextInstanceId = 1

function shuffle<T>(items: T[]): T[] {
  const result = [...items]

  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }

  return result
}

function createSampleDeck(): string[] {
  return shuffle(
    Array.from(
      { length: DECK_SIZE },
      (_, i) => deckCards[i % deckCards.length].id
    )
  )
}

function createPlayer(id: string, name: string, selectedDeck?: readonly string[]): Player {
  const deck = selectedDeck ? shuffle([...selectedDeck]) : createSampleDeck()
  const hand = deck.splice(0, INITIAL_HAND_SIZE)

  return {
    id,
    name,
    leaderHealth: 20,
    leaderMaxHealth: 20,
    pp: 0,
    maxPp: 0,
    energy: 0,
    deck,
    hand,
    field: [],
    graveyard: [],
  }
}

export function createInitialGameState(decks?: readonly [DeckDefinition, DeckDefinition]): GameState {
  if (decks) {
    for (const [index, deck] of decks.entries()) {
      const errors = validateDeck(deck)
      if (errors.length) throw new Error(`プレイヤー${index + 1}のデッキが不正です: ${errors.join(' / ')}`)
    }
  }
  const p1 = createPlayer('player1', '空', decks?.[0].cards)
  const p2 = createPlayer('player2', '蛍', decks?.[1].cards)

  return {
    turn: 1,
    currentPlayerId: p1.id,
    players: [p1, p2],
    phase: 'mulligan',
    winnerId: null,
  }
}

export { getCard } from '../data/cardRegistry'

/**
 * マリガン
 */
export function confirmMulligan(
  state: GameState,
  selectedIndices: number[]
): GameState {
  if (state.phase !== 'mulligan') return state
  if (state.winnerId !== null) return state

  const index = state.players.findIndex(
    p => p.id === state.currentPlayerId
  )
  if (index < 0) return state

  const player = state.players[index]
  const chosen = new Set(
    selectedIndices.filter(
      i =>
        Number.isInteger(i) &&
        i >= 0 &&
        i < player.hand.length
    )
  )

  const returned = player.hand.filter(
    (_, i) => chosen.has(i)
  )
  const kept = player.hand.filter(
    (_, i) => !chosen.has(i)
  )
  const deck = shuffle([...player.deck, ...returned])

  const updated: Player = {
    ...player,
    hand: [...kept, ...deck.slice(0, returned.length)],
    deck: deck.slice(returned.length),
  }

  const players = [...state.players] as [Player, Player]
  players[index] = updated

  if (index === 0) {
    return {
      ...state,
      players,
      currentPlayerId: players[1].id,
    }
  }

  players[0] = {
    ...players[0],
    pp: 1,
    maxPp: 1,
  }

  return {
    ...state,
    players,
    currentPlayerId: players[0].id,
    turn: 1,
    phase: 'main',
  }
}

/**
 * プレイ時の対象選択判定
 */
/** Targeted friendly fanfares select existing allies only, never the summoned follower. */
export function needsFriendlyPlayTarget(card: Card): boolean {
  return ['C021', 'C044', 'C066', 'C081', 'C091', 'C030', 'C116', 'C117', 'C121'].includes(card.id)
}

export function needsPlayTarget(card: Card): boolean {
  return card.id === 'C018' || card.id === 'C116' || card.id === 'C128' || card.id === 'token-musou-no-hitotachi' || (card.effects ?? []).some(
    effect =>
      effect.trigger === 'on_play' &&
      effect.target === 'selected_enemy_follower'
  )
}

export function canPlayCard(
  state: GameState,
  handIndex: number
): boolean {
  if (state.phase !== 'main') return false
  if (state.winnerId !== null) return false

  const owner = state.players.find(
    p => p.id === state.currentPlayerId
  )
  const enemy = state.players.find(
    p => p.id !== state.currentPlayerId
  )

  if (!owner || !enemy) return false

  const cardId = owner.hand[handIndex]
  const card = cardId ? getCard(cardId) : undefined

  if (!card || !['follower', 'spell', 'amulet'].includes(card.type) || card.implementationStatus === 'data_only') return false
  if (owner.pp < card.cost) return false
  // C030 must have a living allied follower to receive its on-attack effect.
  if (card.id === 'C030' && !owner.field.some(f => f.health > 0)) return false
  if ((card.id === 'C117' || card.id === 'C121') && !owner.field.some(f => f.health > 0)) return false
  if (card.id === 'C123' && owner.hand.length < 2) return false
  if (card.id === 'C116' &&
      !owner.field.some(f => f.health > 0) &&
      !enemy.field.some(f => f.health > 0 &&
        !f.keywords.includes('aura') && !f.keywords.includes('stealth'))) return false
  if (card.type !== 'spell' && owner.field.length + (owner.amulets?.length ?? 0) >= MAX_FIELD_SIZE) return false

  // Targetless fanfares are optional: the follower can still enter the field.
  // Spells whose main effect requires an enemy target remain unplayable without one.
  if (
    card.type === 'spell' && card.id !== 'C116' && needsPlayTarget(card) &&
    !enemy.field.some(f => f.health > 0 && !f.keywords.includes('aura') && !f.keywords.includes('stealth'))
  ) {
    return false
  }

  return true
}

/**
 * 破壊処理とラストワード
 *
 * 同時破壊はターンプレイヤー優先。
 * 同じプレイヤー内では配置順。
 */
function resolveDeaths(state: GameState): GameState {
  let result = state

  for (let pass = 0; pass < 100; pass++) {
    const activeIndex = result.players.findIndex(
      p => p.id === result.currentPlayerId
    )
    if (activeIndex < 0) return result

    const order = [activeIndex, 1 - activeIndex]

    const destroyed = order.flatMap(index =>
      result.players[index].field
        .filter(f => f.health <= 0)
        .map(f => ({
          ownerId: result.players[index].id,
          follower: f,
        }))
    )

    if (destroyed.length === 0) break

    const players = result.players.map(player => {
      const dead = player.field.filter(f => f.health <= 0)
      if (dead.length === 0) return player
      const cardIds = dead.map(f => f.cardId)

      return {
        ...player,
        field: player.field.filter(f => f.health > 0),
        graveyard: [...player.graveyard, ...cardIds],
        destroyedFollowerCardIds: [...(player.destroyedFollowerCardIds ?? []), ...cardIds],
      }
    }) as [Player, Player]

    result = { ...result, players }
    // Show all simultaneous deaths before resolving their Last Words.
    // This is presentation-only; the actual removal order is unchanged.
    result = captureFrame(result, '通常攻撃などによるフォロワー破壊')

    for (const { ownerId, follower } of destroyed) {
      if (result.winnerId !== null) break

      const card = getCard(follower.cardId)
      if (follower.keywords.includes('silenced')) continue

      const beforeAbility = result
      result = resolveEffects(
        result,
        ownerId,
        card?.effects ?? [],
        'on_destroy',
        undefined,
        follower.instanceId,
        resolveDeaths
      )
      result = resolveNeutralDestroy(result, ownerId, follower)
      result = resolvePyroDestroy(result, ownerId, follower)
      result = resolveHydroAdvancedDestroy(result, ownerId, follower)
      if (follower.cardId === 'token-bountiful-core') result = resolveBountifulCoreDestroy(result, ownerId)
      result = cryoDestroy(result, ownerId, follower, resolveDeaths)
      result = electroDestroy(result, ownerId, follower)
      result = resolveAnemoDestroy(result, ownerId, follower)
      result = dendroDestroy(result, ownerId, follower)
      result = archonDestroy(result, ownerId, follower)
      result = resolveGrantedRevival(result, ownerId, follower)
      result = announceAbility(beforeAbility, result, `${card?.name ?? follower.cardId}：ラストワード`)
      // Keep each Last Word distinct, including chained damage and destruction.
      result = captureFrame(result, `${card?.name ?? follower.cardId}：ラストワード解決`)
    }

    if (result.winnerId !== null) break
  }

  return result
}

/**
 * ターン開始・終了時効果
 */
function resolveTurnEffects(
  state: GameState,
  playerId: string,
  trigger: 'turn_start' | 'turn_end'
): GameState {
  const player = state.players.find(
    p => p.id === playerId
  )

  if (!player) return state

  const sourceIds = player.field.map(
    follower => follower.instanceId
  )

  let result = state

  for (const sourceId of sourceIds) {
    if (result.winnerId !== null) break

    const currentOwner = result.players.find(
      p => p.id === playerId
    )
    const source = currentOwner?.field.find(
      f => f.instanceId === sourceId
    )

    if (!source || source.health <= 0) continue

    const card = getCard(source.cardId)
    const beforeAbility = result

    result = resolveEffects(
      result,
      playerId,
      source.keywords.includes('silenced') ? [] : card?.effects ?? [],
      trigger,
      undefined,
      sourceId,
      resolveDeaths
    )

    result = resolveDeaths(result)
    if (result.winnerId === null && trigger === 'turn_end' && !source.keywords.includes('silenced')) {
      result = resolvePyroGoldTurnEnd(result, playerId, sourceId, resolveDeaths)
      result = resolveHydroTurnEnd(result, playerId, sourceId)
      result = resolveHydroAdvancedTurnEnd(result, playerId, sourceId, resolveDeaths)
      result = resolveCryoTurnEnd(result, playerId, sourceId)
      result = cryoTurnEnd(result, playerId, sourceId, resolveDeaths)
      result = electroTurnEnd(result, playerId, sourceId, resolveDeaths)
      result = advancedElectroTurnEnd(result, playerId, sourceId)
      result = advancedAnemoTurnEnd(result, playerId, sourceId, resolveDeaths)
      result = geoTurnEnd(result, playerId, sourceId, resolveDeaths)
      result = dendroTokenTurnEnd(result, playerId, sourceId, resolveDeaths)
      result = dendroGoldTurnEnd(result, playerId, sourceId, resolveDeaths)
      result = resolveDeaths(result)
    }
    result = announceAbility(beforeAbility, result, `${card?.name ?? source.cardId}：${trigger === 'turn_end' ? 'ターン終了時効果' : 'ターン開始時効果'}`, sourceId)
    result = captureFrame(result, `${card?.name ?? source.cardId}：${trigger === 'turn_end' ? 'ターン終了時効果' : 'ターン開始時効果'}`, undefined, sourceId)
  }

  return result
}

/**
 * フォロワーをプレイ
 */
export function playCard(
  state: GameState,
  playerId: string,
  handIndex: number,
  targetId?: string
): GameState {
  if (state.currentPlayerId !== playerId) return state
  if (!canPlayCard(state, handIndex)) return state

  const index = state.players.findIndex(
    p => p.id === playerId
  )
  if (index < 0) return state

  const player = state.players[index]
  const cardId = player.hand[handIndex]
  const card = getCard(cardId)!

  if (card.id === 'C123') {
    // Hand indices refer to the original hand, before the spell is consumed.
    // The spell itself is not eligible to be copied.
    const match = /^hand:(\d+)$/.exec(targetId ?? '')
    const choiceIndex = match ? Number(match[1]) : -1
    if (choiceIndex < 0 || choiceIndex >= player.hand.length ||
        choiceIndex === handIndex || !getCard(player.hand[choiceIndex])) return state
  } else if (card.id === 'C116') {
    const owned = player.field.some(f => f.instanceId === targetId && f.health > 0)
    const enemy = state.players[1 - index]
    const opposed = enemy.field.some(f => f.instanceId === targetId && f.health > 0 &&
      !f.keywords.includes('aura') && !f.keywords.includes('stealth'))
    if (!targetId || (!owned && !opposed)) return state
  } else if (card.id === 'C066' || card.id === 'C081') {
    const choices = player.field.filter(f => f.health > 0 &&
      getCard(f.cardId)?.element === (card.id === 'C081' ? 'anemo' : 'electro'))
    if (choices.length && (!targetId ||
        !choices.some(f => f.instanceId === targetId))) return state
    if (!choices.length && targetId) return state
  } else if (card.id === 'C044' || card.id === 'C021') {
    // Friendly fanfares may buff another existing ally, never the summoned follower.
    // With no other ally, play the follower without triggering its buff.
    const allies = player.field.filter(f => f.health > 0)
    if (allies.length > 0) {
      if (!targetId || targetId === 'self' ||
          !allies.some(f => f.instanceId === targetId)) return state
    } else if (targetId) {
      return state
    }
  } else if (card.id === 'C030' || card.id === 'C117' || card.id === 'C121') {
    // The spell targets an existing ally only; 'self' is reserved for fanfares.
    if (!targetId || targetId === 'self' ||
        !player.field.some(f => f.instanceId === targetId && f.health > 0)) return state
  } else if (needsFriendlyPlayTarget(card) &&
      (!targetId || targetId === 'self' ||
        !player.field.some(f => f.instanceId === targetId && f.health > 0))) {
    return state
  }

  if (needsPlayTarget(card) && card.id !== 'C116') {
    const enemy = state.players[1 - index]
    const validTargets = enemy.field.filter(f => f.health > 0 &&
      !f.keywords.includes('aura') && !f.keywords.includes('stealth'))

    // A follower's targeted fanfare fizzles when no valid target exists;
    // the follower itself still costs PP and enters the field normally.
    if (validTargets.length > 0 || card.type === 'spell') {
      if (!targetId || !validTargets.some(f => f.instanceId === targetId)) return state
    } else if (targetId) {
      return state
    }
  }

  if (card.type === 'spell') {
    const players = [...state.players] as [Player, Player]
    players[index] = {
      ...player,
      pp: player.pp - card.cost,
      hand: player.hand.filter((_, i) => i !== handIndex),
      graveyard: [...player.graveyard, card.id],
    }
    let next: GameState = { ...state, players }
    const beforeAbility = next
    const finishSpell = (after: GameState) => announceAbility(beforeAbility, after, `${card.name}：スペル効果`)
    next = resolveEffects(next, playerId, card.effects ?? [], 'on_play',
      targetId, undefined, resolveDeaths)
    if (next.winnerId !== null) return finishSpell(next)
    next = resolveNeutralPlay(next, playerId, card, targetId)
    if (next.winnerId !== null) return finishSpell(next)
    next = resolvePyroSpell(next, playerId, card.id, targetId, resolveDeaths)
    next = resolveHydroSpell(next, playerId, card.id)
    next = cryoSpell(next, playerId, card.id, resolveDeaths)
    next = electroSpell(next, playerId, card.id)
    next = advancedElectroSpell(next, playerId, card.id, resolveDeaths)
    next = advancedAnemoSpell(next, playerId, card.id, targetId)
    next = geoSpell(next, playerId, card.id, resolveDeaths, targetId)
    next = dendroSpell(next, playerId, card.id,
      card.id === 'C123' ? player.hand[Number(targetId!.slice(5))] : undefined)
    next = dendroSilverSpell(next, playerId, card.id, resolveDeaths)
    next = archonSpell(next, playerId, card.id, targetId, resolveDeaths)
    if (card.id === 'C030') next = grantRaincutter(next, playerId, targetId)
    return finishSpell(resolveDeaths(next))
  }

  if (card.type === 'amulet') {
    const players = [...state.players] as [Player, Player]
    players[index] = {
      ...player,
      pp: player.pp - card.cost,
      hand: player.hand.filter((_, i) => i !== handIndex),
    }
    const next = { ...state, players }
    if (card.id === 'C118') return resolveCardinalPlay(next, playerId, resolveDeaths)
    if (card.id === 'C119') return resolveKresnikFurnacePlay(next, playerId)
    if (card.id === 'C016') return resolvePyroAmuletPlay(next, playerId)
    if (card.id === 'C072') return resolveAnemoAmuletPlay(next, playerId, card.id)
    if (card.id === 'C076') return advancedAnemoAmuletPlay(next, playerId, card.id)
    if (card.id === 'C087') return geoAmuletPlay(next, playerId, card.id)
    if (card.id === 'C107') return dendroAmuletPlay(next, playerId, card.id)
    return next
  }

  const follower: Follower = {
    instanceId: `follower-${nextInstanceId++}`,
    cardId: card.id,
    attack: card.attack ?? 0,
    health: card.health ?? 1,
    maxHealth: card.health ?? 1,

    skillUsed: false,
    burstUsed: false,

    aura: [],
    shield: {
      normal: 0,
      crystallize: 0,
    },
    canAttack: Boolean(card.keywords?.includes('storm') ||
      card.keywords?.includes('rush')),
    hasAttacked: false,
    keywords: [...(card.keywords ?? []),
      ...(card.keywords?.includes('rush') ? ['rush_only'] : [])],
  }

  const players = [...state.players] as [Player, Player]

  players[index] = {
    ...player,
    pp: player.pp - card.cost,
    hand: player.hand.filter((_, i) => i !== handIndex),
    field: [...player.field, restoreInherentAura(follower)],
  }

  let result: GameState = {
    ...state,
    players,
  }

  const placed = result
  result = resolveEffects(
    result,
    playerId,
    card.effects ?? [],
    'on_play',
    targetId,
    follower.instanceId,
    resolveDeaths
  )

  if (result.winnerId === null) {
    result = resolveNeutralPlay(result, playerId, card)
    result = resolvePyroGoldPlay(result, playerId, card.id, follower.instanceId, targetId)
    result = resolveHydroAdvancedPlay(result, playerId, card.id)
    if (card.id === 'C124') result = resolveNilouPlay(result, playerId)
    result = resolveCryoPlay(result, playerId, card.id)
    result = cryoPlay(result, playerId, card.id, follower.instanceId, targetId)
    result = electroPlay(result, playerId, card.id)
    result = advancedElectroPlay(result, playerId, card.id, follower.instanceId, targetId)
    result = resolveAnemoPlay(result, playerId, card.id)
    result = advancedAnemoPlay(result, playerId, card.id, follower.instanceId, targetId)
    result = geoPlay(result, playerId, card.id)
    result = dendroPlay(result, playerId, card.id)
    result = dendroGoldPlay(result, playerId, card.id)
    result = archonPlay(result, playerId, card.id, targetId, follower.instanceId)
  }
  return announceAbility(placed, resolveDeaths(result), `${card.name}：${card.description?.includes('【ファンファーレ】') ? 'ファンファーレ' : '登場時効果'}`, follower.instanceId)
}

export type AbilityKind = 'skill' | 'burst'

export function needsFriendlyAbilityTarget(card: Card, kind: AbilityKind): boolean {
  return card.id === 'C066' && kind === 'skill'
}

export function needsAbilityTarget(card: Card, kind: AbilityKind): boolean {
  const ability = kind === 'skill' ? card.elementalSkill : card.elementalBurst
  return ((['C049','C099','C111','C112','C113','C115'].includes(card.id)) && kind === 'skill') || (ability?.effects ?? []).some(effect =>
    effect.target === 'selected_enemy_follower')
}

export function canUseAbility(
  state: GameState,
  followerId: string,
  kind: AbilityKind
): boolean {
  if (state.phase !== 'main' || state.winnerId !== null) return false
  const index = state.players.findIndex(p => p.id === state.currentPlayerId)
  if (index < 0) return false
  const owner = state.players[index]
  const follower = owner.field.find(f => f.instanceId === followerId)
  if (!follower || follower.health <= 0 ||
      follower.keywords.includes('frozen') || follower.keywords.includes('silenced')) return false
  const card = getCard(follower.cardId)
  const ability = kind === 'skill' ? card?.elementalSkill : card?.elementalBurst
  if (!ability || (kind === 'skill'
    ? (card?.id === 'C023' || card?.id === 'C069' || card?.id === 'C084'
      ? (follower.skillUsesThisTurn ?? (follower.skillUsed ? 1 : 0)) >= (card?.id === 'C084' ? 2 : 3)
      : follower.skillUsed)
    : follower.burstUsed)) return false
  if (kind === 'skill' && owner.pp < (ability.ppCost ?? 0)) return false
  if (kind === 'skill' && card?.id === 'C083' && !owner.hand.some(id =>
      ['pyro', 'hydro', 'cryo', 'electro'].includes(getCard(id)?.element ?? ''))) return false
  if (kind === 'skill' && ['C019', 'C020', 'C038', 'C039', 'C053', 'C054', 'C064', 'C095', 'C097', 'C100', 'C098', 'C109', 'C114'].includes(card?.id ?? '') &&
      owner.field.length + (owner.amulets?.length ?? 0) >= MAX_FIELD_SIZE) return false
  if (kind === 'skill' && card?.id === 'C069' &&
      owner.field.length + (owner.amulets?.length ?? 0) >= MAX_FIELD_SIZE) return false
  if (kind === 'skill' && card?.id === 'C066' &&
      !owner.field.some(f => f.health > 0 && getCard(f.cardId)?.element === 'electro')) return false
  if (kind === 'burst' && owner.energy < (ability.energyCost ?? 0)) return false
  if (kind === 'burst' && card?.id === 'C130' && owner.graveyard.length < 10) return false
  if (kind === 'burst' && card?.id === 'C125' &&
      owner.field.length + (owner.amulets?.length ?? 0) >= MAX_FIELD_SIZE) return false
  if (card && needsFriendlyAbilityTarget(card, kind) &&
      !owner.field.some(f => f.health > 0 && getCard(f.cardId)?.element === 'electro')) return false
  if (card && needsAbilityTarget(card, kind) && !state.players[1 - index].field.some(f => f.health > 0 && !f.keywords.includes('aura') && !f.keywords.includes('stealth'))) {
    return false
  }
  return true
}

export function activateAbility(
  state: GameState,
  followerId: string,
  kind: AbilityKind,
  targetId?: string
): GameState {
  if (!canUseAbility(state, followerId, kind)) return state
  const index = state.players.findIndex(p => p.id === state.currentPlayerId)
  if (index < 0) return state
  const owner = state.players[index]
  const follower = owner.field.find(f => f.instanceId === followerId)!
  const card = getCard(follower.cardId)!
  const ability = kind === 'skill' ? card.elementalSkill! : card.elementalBurst!
  if (needsAbilityTarget(card, kind)) {
    const choices = state.players[1 - index].field.filter(f => f.health > 0 &&
      !f.keywords.includes('aura') && !f.keywords.includes('stealth'))
    const targets = targetId?.split('|') ?? []
    if (card.id === 'C049' && kind === 'skill') {
      const required = Math.min(2, choices.length)
      if (targets.length !== required || new Set(targets).size !== required ||
          !targets.every(id => choices.some(f => f.instanceId === id))) return state
    } else if (!targetId || targets.length !== 1 ||
        !choices.some(f => f.instanceId === targetId)) {
      return state
    }
  }
  if (card.id === 'C129' && kind === 'skill' &&
      targetId !== 'mode:ousia' && targetId !== 'mode:pneuma') return state
  if (card.id === 'C083' && kind === 'skill') {
    if (!targetId?.startsWith('hand:')) return state
    const handIndex = Number(targetId.slice(5))
    if (!Number.isInteger(handIndex) || handIndex < 0 || handIndex >= owner.hand.length ||
        !['pyro','hydro','cryo','electro'].includes(getCard(owner.hand[handIndex])?.element ?? '')) return state
  }
  if (card.id === 'C066' && kind === 'skill' && (!targetId ||
      !owner.field.some(f => f.instanceId === targetId && f.health > 0 &&
        getCard(f.cardId)?.element === 'electro'))) return state
  const players = [...state.players] as [Player, Player]
  players[index] = {
    ...owner,
    energy: kind === 'skill'
      ? Math.min(5, owner.energy + 1)
      : owner.energy - (ability.energyCost ?? 0),
    pp: kind === 'skill' ? owner.pp - (ability.ppCost ?? 0) : owner.pp,
    graveyard: kind === 'burst' && card.id === 'C130'
      ? owner.graveyard.slice(10) : owner.graveyard,
    field: owner.field.map(f =>
      f.instanceId === followerId
        ? { ...f,
            skillUsed: kind === 'skill' ? true : f.skillUsed,
            skillUsesThisTurn: kind === 'skill'
              ? (f.skillUsesThisTurn ?? (f.skillUsed ? 1 : 0)) + 1 : f.skillUsesThisTurn,
            burstUsed: kind === 'burst' ? true : f.burstUsed }
        : f),
  }
  let result: GameState = { ...state, players }
  const beforeAbility = result
  if (card.id === 'C023' && kind === 'skill' && targetId) {
    result = resolveDilucSkill(result, index, followerId, targetId)
  } else if (card.id === 'C023' && kind === 'burst') {
    result = resolveDilucBurst(result, owner.id, resolveDeaths)
  } else {
    result = resolveEffects(
      result, owner.id, ability.effects, kind, targetId, followerId,
      resolveDeaths
    )
  }
  if (result.winnerId === null && kind === 'skill') {
    result = resolvePyroGoldSkill(result, owner.id, card.id)
    if (card.id === 'C025') {
      const player = result.players[index]
      const players = [...result.players] as [Player, Player]
      players[index] = { ...player, field: player.field.map(f =>
        f.instanceId === followerId
          ? { ...f, keywords: [...f.keywords.filter(k => k !== 'normal_attack_pyro'),
              'normal_attack_pyro'] } : f) }
      result = { ...result, players }
    }
  }
  if (result.winnerId === null && kind === 'skill') {
    result = resolveHydroAdvancedSkill(result, owner.id, followerId, card.id)
    if (card.id === 'C124') result = resolveNilouSkill(result, owner.id, followerId, resolveDeaths)
    result = cryoSkill(result, owner.id, card.id, followerId, targetId, resolveDeaths)
    result = advancedElectroSkill(result, owner.id, followerId, card.id, targetId, resolveDeaths)
    result = resolveAnemoSkill(result, owner.id, followerId, card.id)
    result = advancedAnemoSkill(result, owner.id, card.id, followerId, targetId, resolveDeaths)
    result = geoSkill(result, owner.id, followerId, card.id)
    if (card.id === 'C099') result = geoNaviaSkill(result, owner.id, targetId)
    result = dendroGoldSkill(result, owner.id, followerId, card.id, targetId)
    result = dendroLegendarySkill(result, owner.id, card.id, targetId)
    result = archonSkill(result, owner.id, card.id, followerId, resolveDeaths, targetId)
  }
  if (result.winnerId === null && kind === 'burst') {
    if (card.id === 'C024') result = transformLyney(result, index, followerId)
    result = resolveHydroAdvancedBurst(result, owner.id, followerId, card.id, resolveDeaths)
    if (card.id === 'C124') result = resolveNilouBurst(result, owner.id, resolveDeaths)
    result = cryoBurst(result, owner.id, card.id, resolveDeaths)
    result = advancedElectroBurst(result, owner.id, followerId, card.id, resolveDeaths)
    result = advancedAnemoBurst(result, owner.id, card.id, followerId, resolveDeaths)
    result = geoBurst(result, owner.id, card.id, resolveDeaths)
    if(card.id==='C098')result=geoChioriBurst(result,owner.id,resolveDeaths)
    if (card.id === 'C099') result = geoNaviaBurst(result, owner.id, resolveDeaths)
    result = dendroLegendaryBurst(result, owner.id, card.id, resolveDeaths)
    result = archonBurst(result, owner.id, card.id, followerId, resolveDeaths)
  }
  return announceAbility(beforeAbility, resolveDeaths(result), `${card.name}：元素${kind === 'skill' ? 'スキル' : '爆発'}・${ability.name}`, followerId)
}

export function canFollowerAttack(
  follower: Follower
): boolean {
  return (
    follower.health > 0 &&
    !follower.keywords.includes('frozen') &&
    !follower.keywords.includes('petrified') &&
    !follower.keywords.includes('cannot_attack') &&
    follower.canAttack &&
    (follower.keywords.includes('double_attack')
      ? (follower.attacksThisTurn ?? (follower.hasAttacked ? 1 : 0)) < 2
      : !follower.hasAttacked)
  )
}

/**
 * フォロワー同士の通常攻撃
 */
export function attackFollower(
  state: GameState,
  attackerId: string,
  targetId: string
): GameState {
  if (state.phase !== 'main') return state
  if (state.winnerId !== null) return state

  const index = state.players.findIndex(
    p => p.id === state.currentPlayerId
  )
  if (index < 0) return state

  const enemyIndex = 1 - index
  let owner = state.players[index]
  let enemy = state.players[enemyIndex]

  let attacker = owner.field.find(
    f => f.instanceId === attackerId
  )
  let defender = enemy.field.find(
    f => f.instanceId === targetId
  )

  if (!attacker || !defender || defender.health <= 0 ||
      defender.keywords.includes('intimidate') ||
      defender.keywords.includes('stealth')) return state
  if (!canFollowerAttack(attacker)) return state
  if (isGuarded(enemy) && !defender.keywords.includes('guard') &&
      !attacker.keywords.includes('ignore_guard') &&
      !attacker.keywords.includes('plunge_attack') && !archonIgnoreGuard(owner)) return state

  state = announceAbility(state, geoEngage(state, owner.id, attackerId, targetId), '交戦時能力')
  state = announceAbility(state, catBoxEngage(state, owner.id, attackerId, targetId, resolveDeaths), 'ビックラキャット・ボックス：交戦時能力')
  state = announceAbility(state, resolveNilouEngage(state, attackerId, targetId, resolveDeaths), 'ニィロウ：交戦時能力')
  if (state.winnerId !== null) return state
  owner = state.players[index]
  enemy = state.players[enemyIndex]
  attacker = owner.field.find(f => f.instanceId === attackerId)
  defender = enemy.field.find(f => f.instanceId === targetId)
  if (!attacker || !defender || attacker.health <= 0 || defender.health <= 0) return state

  const declared: GameState = {
    ...state,
    players: state.players.map((p, i) => i !== index ? p : ({
      ...p,
      field: p.field.map(f => f.instanceId === attackerId
        ? { ...f, keywords: f.keywords.filter(k => k !== 'stealth') }
        : f),
    })) as [Player, Player],
  }
  const archonTriggered = archonAttack(declared, owner.id, attackerId, targetId, resolveDeaths)
  let swept = attacker.keywords.includes('silenced') ? archonTriggered : raincutterAttackFollower(
    dendroLegendaryAttack(geoSweepAttack(archonTriggered, owner.id, attackerId, resolveDeaths), owner.id, attackerId, resolveDeaths),
    owner.id, attackerId, targetId, resolveDeaths)
  swept = announceAbility(declared, swept, '攻撃時能力', attackerId)
  if (swept.winnerId !== null || !swept.players[index].field.some(f => f.instanceId === attackerId && f.health > 0)) return swept
  // Attack declaration consumes the attack even if its triggered AoE destroys the target.
  if (!swept.players[enemyIndex].field.some(f => f.instanceId === targetId && f.health > 0)) {
    const players = [...swept.players] as [Player, Player]
    players[index] = { ...players[index], field: players[index].field.map(f =>
      f.instanceId === attackerId ? { ...f, hasAttacked: true,
        attacksThisTurn: (f.attacksThisTurn ?? (f.hasAttacked ? 1 : 0)) + 1 } : f) }
    return { ...swept, players }
  }
  let buffed = attacker.keywords.includes('silenced') ? swept : dendroAttack(geoAttack(
    advancedAnemoAttack(
    resolveAnemoAttack(
    advancedElectroAttack(
    electroAttack(
    cryoAttack(
      resolveHydroAdvancedAttack(
        resolveHydroAttack(
          resolveLegendaryAttack(
            applyNeutralAttackBuff(swept, owner.id, attackerId), owner.id, attackerId
          ), owner.id, attackerId
        ), owner.id, attackerId
      ), owner.id, attackerId
    ), owner.id, attackerId
    ), owner.id, attackerId
    ), owner.id, attackerId
    ), owner.id, attackerId
    ), owner.id, attackerId
  ), owner.id, attackerId)
  // Snapshot a real pre-damage change caused by attack-triggered abilities.
  // A normal attack with no such change is discarded during compaction.
  buffed = announceAbility(swept, buffed, '攻撃時能力', attackerId)
  buffed = captureFrame(buffed, '攻撃時能力', undefined, attackerId)
  const boostedOwner = buffed.players[index]
  const boostedAttacker = boostedOwner.field.find(f => f.instanceId === attackerId)!
  const attackDamage = effectiveAttack(buffed, owner.id, boostedAttacker)
  const currentDefender = swept.players[enemyIndex].field.find(f => f.instanceId === targetId)!
  const counterDamage = effectiveAttack(swept, enemy.id, currentDefender)
  const attackerElement = normalAttackElement(boostedAttacker)
  const defenderElement = defender.keywords.includes('silenced')
    ? undefined : getCard(defender.cardId)?.normalAttackElement

  // 両フォロワーの被ダメージを先に確定し、反応の副次効果を解決する。
  const toAttacker = resolveElementalDamage(
    boostedAttacker, counterDamage, defenderElement
  )
  const toDefender = resolveElementalDamage(
    currentDefender, attackDamage, attackerElement
  )
  const players = [...buffed.players] as [Player, Player]
  players[index] = {
    ...boostedOwner,
    field: boostedOwner.field.map(f =>
      f.instanceId === attackerId
        ? { ...toAttacker.follower, hasAttacked: true,
          attacksThisTurn: (boostedAttacker.attacksThisTurn ??
            (boostedAttacker.hasAttacked ? 1 : 0)) + 1 }
        : f
    ),
  }
  players[enemyIndex] = {
    ...buffed.players[enemyIndex],
    field: buffed.players[enemyIndex].field.map(f =>
      f.instanceId === targetId ? toDefender.follower : f
    ),
  }

  // Record simultaneous combat damage while both followers still occupy the field.
  // Death and Last Word animations must follow in subsequent frames.
  let result = captureFrame({ ...buffed, players }, '通常攻撃：双方のダメージ')
  result = resolveReactionConsequence(
    result, enemyIndex, targetId, toDefender.reaction, toDefender.reactedElement, index
  )
  result = resolveReactionConsequence(
    result, index, attackerId, toAttacker.reaction, toAttacker.reactedElement, enemyIndex
  )
  result = resolveDeaths(result)
  const beforeAfterAttack = result
  result = resolvePyroAttackAfter(result, owner.id, attackerId)
  if (!attacker.keywords.includes('silenced')) {
    result = advancedElectroAttackAfter(result, owner.id, attackerId, resolveDeaths)
    result = advancedAnemoAttackAfter(result, owner.id, attackerId)
  }
  return announceAbility(beforeAfterAttack, result, '攻撃後の能力', attackerId)
}

/**
 * 相手リーダーへの通常攻撃
 */
export function attackLeader(
  state: GameState,
  attackerId: string
): GameState {
  if (state.phase !== 'main') return state
  if (state.winnerId !== null) return state

  const index = state.players.findIndex(
    p => p.id === state.currentPlayerId
  )
  if (index < 0) return state

  const enemyIndex = 1 - index
  const owner = state.players[index]
  const enemy = state.players[enemyIndex]

  const attacker = owner.field.find(
    f => f.instanceId === attackerId
  )

  if (!attacker || !canFollowerAttack(attacker) ||
      (attacker.keywords.includes('rush_only') && !attacker.keywords.includes('storm')) ||
      (isGuarded(enemy) && !attacker.keywords.includes('plunge_attack') &&
        !attacker.keywords.includes('ignore_guard') && !archonIgnoreGuard(owner))) {
    return state
  }

  const declared: GameState = {
    ...state,
    players: state.players.map((p, i) => i !== index ? p : ({
      ...p,
      field: p.field.map(f => f.instanceId === attackerId
        ? { ...f, keywords: f.keywords.filter(k => k !== 'stealth') }
        : f),
    })) as [Player, Player],
  }
  const archonTriggered = archonAttack(declared, owner.id, attackerId, undefined, resolveDeaths)
  let triggered = attacker.keywords.includes('silenced') ? archonTriggered : raincutterAttackLeader(dendroLegendaryAttack(archonTriggered, owner.id, attackerId, resolveDeaths), owner.id, attackerId)
  triggered = announceAbility(declared, triggered, '攻撃時能力', attackerId)
  if (triggered.winnerId !== null || !triggered.players[index].field.some(f=>f.instanceId===attackerId&&f.health>0)) return triggered
  let buffed = attacker.keywords.includes('silenced') ? triggered : dendroAttack(geoAttack(
    advancedAnemoAttack(
    resolveAnemoAttack(
    advancedElectroAttack(
    electroAttack(
    cryoAttack(
      resolveHydroAdvancedAttack(
        resolveHydroAttack(
          resolveLegendaryAttack(
            applyNeutralAttackBuff(triggered, owner.id, attackerId), owner.id, attackerId
          ), owner.id, attackerId
        ), owner.id, attackerId
      ), owner.id, attackerId
    ), owner.id, attackerId
    ), owner.id, attackerId
    ), owner.id, attackerId
    ), owner.id, attackerId
    ), owner.id, attackerId
  ), owner.id, attackerId)
  // Snapshot a real pre-damage change caused by attack-triggered abilities.
  // A normal attack with no such change is discarded during compaction.
  buffed = announceAbility(triggered, buffed, '攻撃時能力', attackerId)
  buffed = captureFrame(buffed, '攻撃時能力', undefined, attackerId)
  const boostedOwner = buffed.players[index]
  const boostedAttacker = boostedOwner.field.find(f => f.instanceId === attackerId)!
  const leaderResolved = resolveDeaths(resolveLeaderElementalHit(
    buffed, enemyIndex, effectiveAttack(buffed, owner.id, boostedAttacker),
    normalAttackElement(boostedAttacker), index
  ))
  const latestOwner = leaderResolved.players[index]
  const players = [...leaderResolved.players] as [Player, Player]

  players[index] = {
    ...latestOwner,
    field: latestOwner.field.map(f =>
      f.instanceId === attackerId
        ? { ...f, hasAttacked: true,
          attacksThisTurn: (f.attacksThisTurn ?? (f.hasAttacked ? 1 : 0)) + 1 }
        : f
    ),
  }

  const beforeAfterAttack = { ...leaderResolved, players }
  let result = resolvePyroAttackAfter(beforeAfterAttack, owner.id, attackerId)
  result = advancedElectroAttackAfter(result, owner.id, attackerId, resolveDeaths)
  result = advancedAnemoAttackAfter(result, owner.id, attackerId)
  return announceAbility(beforeAfterAttack, result, '攻撃後の能力', attackerId)
}

/**
 * デッキから1枚ドロー
 */
function drawCard(player: Player): {
  player: Player
  deckOut: boolean
} {
  if (player.deck.length === 0) {
    return { player, deckOut: true }
  }

  const [card, ...deck] = player.deck

  return {
    player: {
      ...player,
      deck,
      hand:
        player.hand.length >= MAX_HAND_SIZE
          ? player.hand
          : [...player.hand, card],
    },
    deckOut: false,
  }
}

/**
 * ターン終了・次ターン開始
 */
export function endTurn(state: GameState): GameState {
  if (state.phase !== 'main') return state
  if (state.winnerId !== null) return state

  const currentIndex = state.players.findIndex(
    p => p.id === state.currentPlayerId
  )
  if (currentIndex < 0) return state

  const nextIndex = 1 - currentIndex
  const currentId = state.players[currentIndex].id
  const nextId = state.players[nextIndex].id

  // 1. ターン終了時効果
  let result = resolveTurnEffects(
    state,
    currentId,
    'turn_end'
  )

  if (result.winnerId !== null) {
    return result
  }

  let beforeAutomatic = result
  result = resolveNeutralTurnEnd(result, currentId)
  result = announceAbility(beforeAutomatic, result, '無元素のターン終了時効果')
  result = captureFrame(result, '無元素のターン終了時効果')
  if (result.winnerId !== null) return result
  beforeAutomatic = result

  result = resolvePyroTurnEnd(result, currentId, resolveDeaths)
  result = archonTurnEnd(result, currentId, resolveDeaths)
  result = announceAbility(beforeAutomatic, result, '炎元素・アミュレットのターン終了時効果')
  result = captureFrame(result, '炎元素・アミュレットのターン終了時効果')
  if (result.winnerId !== null) return result
  beforeAutomatic = result

  result = resolveHydroPermanentsTurnEnd(result, currentId, resolveDeaths)
  result = announceAbility(beforeAutomatic, result, '水元素・アミュレットのターン終了時効果')
  result = captureFrame(result, '水元素・アミュレットのターン終了時効果')
  if (result.winnerId !== null) return result
  beforeAutomatic = result

  result = cryoCrestsEnd(result, currentId, resolveDeaths)
  result = resolveKresnikFurnaceTurnEnd(result, currentId)
  result = announceAbility(beforeAutomatic, result, '氷元素・クレスト・アミュレットのターン終了時効果')
  result = captureFrame(result, '氷元素・クレスト・アミュレットのターン終了時効果')
  if (result.winnerId !== null) return result
  beforeAutomatic = result

  result = electroAmuletsTurnEnd(result, currentId, resolveDeaths)
  result = announceAbility(beforeAutomatic, result, '雷元素・アミュレットのターン終了時効果')
  result = captureFrame(result, '雷元素・アミュレットのターン終了時効果')
  if (result.winnerId !== null) return result
  beforeAutomatic = result

  result = resolveAnemoAmuletsTurnEnd(result, currentId)
  result = announceAbility(beforeAutomatic, result, '風元素・アミュレットのターン終了時効果')
  result = captureFrame(result, '風元素・アミュレットのターン終了時効果')
  if (result.winnerId !== null) return result
  beforeAutomatic = result

  result = geoNaviaCrestsTurnEnd(result, currentId, resolveDeaths)
  result = announceAbility(beforeAutomatic, result, '岩元素・クレストのターン終了時効果')
  result = captureFrame(result, '岩元素・クレストのターン終了時効果')
  if (result.winnerId !== null) return result
  beforeAutomatic = result

  result = geoAmuletsTurnEnd(result, currentId, resolveDeaths)
  result = announceAbility(beforeAutomatic, result, '岩元素・アミュレットのターン終了時効果')
  result = captureFrame(result, '岩元素・アミュレットのターン終了時効果')
  if (result.winnerId !== null) return result
  beforeAutomatic = result

  result = dendroAmuletsTurnEnd(result, currentId)
  result = announceAbility(beforeAutomatic, result, '草元素・アミュレットのターン終了時効果')
  result = captureFrame(result, '草元素・アミュレットのターン終了時効果')
  if (result.winnerId !== null) return result
  beforeAutomatic = result

  result = dendroColleiAmberTurnEnd(result, currentId, resolveDeaths)
  result = announceAbility(beforeAutomatic, result, 'コレアンバーのターン終了時効果')
  result = captureFrame(result, 'コレアンバーのターン終了時効果')
  if (result.winnerId !== null) return result
  beforeAutomatic = result

  result = dendroLumidouceTurnEnd(result, currentId, resolveDeaths)
  result = announceAbility(beforeAutomatic, result, 'ルミドゥースのターン終了時効果')
  result = captureFrame(result, 'ルミドゥースのターン終了時効果')
  if (result.winnerId !== null) return result
  beforeAutomatic = result

  result = advancedAnemoAmuletsTurnEnd(result, currentId, resolveDeaths)
  result = announceAbility(beforeAutomatic, result, '風元素の追加ターン終了時効果')
  result = captureFrame(result, '風元素の追加ターン終了時効果')
  if (result.winnerId !== null) return result
  beforeAutomatic = result
  result = advancedAnemoBothTurnEnd(result, resolveDeaths)
  result = announceAbility(beforeAutomatic, result, '両プレイヤーへのターン終了時効果')
  result = captureFrame(result, '両プレイヤーへのターン終了時効果')
  if (result.winnerId !== null) return result
  result = resetAnemoTurnStatuses(result, currentId)
  result = resetArchonTurnBuffs(result, currentId)

  // 燃焼：持ち主のターン終了時に1ダメージ、残りターンを1減らす。
  // ダメージ・持続時間は暫定のテスト仕様。
  const burnPlayers = result.players.map(p => p.id !== currentId ? p : ({
    ...p,
    field: p.field.map(f => {
      const status = f.keywords.find(k => k.startsWith('burning:'))
      if (!status) return f
      const count = Number(status.slice(8)) || 0
      return {
        ...f,
        ...absorbDamage(f, 1),
        keywords: [
          ...f.keywords.filter(k => !k.startsWith('burning:')),
          ...(count > 1 ? [`burning:${count - 1}`] : []),
        ],
      }
    }),
  })) as [Player, Player]
  result = captureFrame(announceAbility(result, resolveDeaths({ ...result, players: burnPlayers }),
    '燃焼ダメージ'), '燃焼ダメージ')
  if (result.winnerId !== null) return result

  // 草原核：ターン終了時に現在体力Xを確定し、X回発動する。
  // 1回ごとに自身以外のランダムな味方フォロワーへ2ダメージを与え、
  // 自身を+0/-1する（最大体力と現在体力を1ずつ減少、ダメージではない）。
  // 対象がいなくても+0/-1は行う。複数の核は配置順に処理する。
  const coreIds = result.players[currentIndex].field
    .filter(f => f.cardId === 'dendro-core' && f.health > 0)
    .map(f => f.instanceId)
  for (const coreId of coreIds) {
    if (result.winnerId !== null) break
    const core = result.players[currentIndex].field.find(f => f.instanceId === coreId)
    if (!core || core.health <= 0) continue
    const repetitions = Math.max(0, Math.trunc(core.health))
    for (let n = 0; n < repetitions; n++) {
      const owner = result.players[currentIndex]
      const activeCore = owner.field.find(f => f.instanceId === coreId)
      if (!activeCore || activeCore.health <= 0) break
      const candidates = owner.field.filter(f =>
        f.instanceId !== coreId && f.health > 0)
      const chosen = candidates.length
        ? candidates[Math.floor(Math.random() * candidates.length)]
        : undefined
      const players = [...result.players] as [Player, Player]
      players[currentIndex] = {
        ...owner,
        field: owner.field.map(f => {
          if (f.instanceId === coreId) return {
            ...f, health: f.health - 1, maxHealth: f.maxHealth - 1,
          }
          return chosen && f.instanceId === chosen.instanceId
            ? absorbDamage(f, 2) : f
        }),
      }
      result = captureFrame(
        announceAbility(result, resolveDeaths({ ...result, players }), '草原核：ターン終了時効果', coreId),
        '草原核：2ダメージ・自身を+0/-1'
      )
      if (result.winnerId !== null) break
    }
  }
  if (result.winnerId !== null) return result

  // 烈開花が与えたリーダー燃焼：自ターン終了時に1ダメージ、3回で終了。
  const burningLeader = result.players[currentIndex]
  if ((burningLeader.leaderBurningTurns ?? 0) > 0) {
    const hp = Math.max(0, burningLeader.leaderHealth - 1)
    const players = [...result.players] as [Player, Player]
    players[currentIndex] = {
      ...burningLeader,
      leaderHealth: hp,
      leaderBurningTurns: (burningLeader.leaderBurningTurns ?? 0) - 1,
    }
    result = announceAbility(result, {
      ...result,
      players,
      winnerId: hp === 0 ? players[nextIndex].id : result.winnerId,
    }, 'リーダーの燃焼ダメージ')
    result = captureFrame(result, 'リーダーの燃焼ダメージ')
    if (result.winnerId !== null) return result
  }

  // 凍結は持ち主のターン終了時に解除（次の自分のターン1回を行動不可）。
  // 将来の元素スキル・元素爆発も同じ frozen キーワードを参照する。
  const endedPlayers = result.players.map(p => (
    p.id === currentId
      ? {
          ...p,
          field: p.field.map(f => ({
            ...f,
            keywords: f.keywords.filter(k => k !== 'frozen' && k !== 'petrified'),
          })),
        }
      : p
  )) as [Player, Player]
  result = { ...result, players: endedPlayers }

  // 2. 次のプレイヤーへ
  const players = result.players.map(p => ({
    ...p,
    field: p.field.map(f => ({ ...f })),
  })) as [Player, Player]

  const next = players[nextIndex]

  next.maxPp = Math.min(MAX_PP, next.maxPp + 1)
  // A leader can only lose one usable PP on their next turn from Freeze.
  // Maximum PP keeps growing normally. The pending flag is consumed once.
  next.pp = Math.max(0, next.maxPp - (next.leaderFrozenNextTurn ? 1 : 0))
  next.leaderFrozenNextTurn = false

  next.field = next.field.map(f => ({
    ...f,
    canAttack: true,
    hasAttacked: false,
    attacksThisTurn: 0,
    skillUsed: false,
    burstUsed: false,
    skillUsesThisTurn: 0,
    electroChargedTriggersThisTurn: 0,
    swirlDrawsThisTurn: 0,
    dendroBurningTriggersThisTurn: 0,
    geoShieldTriggersThisTurn: 0,
    keywords: f.keywords.filter(keyword => keyword !== 'rush_only'),
  }))

  result = {
    ...result,
    players,
    turn: result.turn + 1,
    currentPlayerId: nextId,
    phase: 'main',
  }

  // Only the owner-turn start advances countdowns. Permanent crests (-1)
  // are preserved. Cardinal handles its on-expiry Last Word separately.
  result = resolveCardinalTurnStart(result, nextId, resolveDeaths)
  if (result.winnerId !== null) return result
  const countdownPlayers = [...result.players] as [Player, Player]
  const countdownOwner = countdownPlayers[nextIndex]
  const tickedAmulets = (countdownOwner.amulets ?? [])
    .map(amulet => amulet.cardId === 'C118' ? amulet
      : { ...amulet, turnsRemaining: amulet.turnsRemaining - 1 })
  const expiredAmulets = tickedAmulets.filter(amulet => amulet.turnsRemaining <= 0)
  countdownPlayers[nextIndex] = {
    ...countdownOwner,
    crests: (countdownOwner.crests ?? [])
      .map(crest => crest.turnsRemaining > 0
        ? { ...crest, turnsRemaining: crest.turnsRemaining - 1 } : crest)
      .filter(crest => crest.turnsRemaining !== 0),
    amulets: tickedAmulets.filter(amulet => amulet.turnsRemaining > 0),
    graveyard: expiredAmulets.length
      ? [...countdownOwner.graveyard, ...expiredAmulets.map(amulet => amulet.cardId)]
      : countdownOwner.graveyard,
  }
  result = captureFrame({ ...result, players: countdownPlayers }, '自分のターン開始時：カウントダウン')
  if (result.winnerId !== null) return result

  // Funny Hat Cat transforms directly to Lyney, without destruction or Last Words.
  result = captureFrame(announceAbility(result, resolveLegendaryTurnStart(result, nextId),
    'ターン開始時の変身'), 'ターン開始時の変身')
  if (result.winnerId !== null) return result

  // Resolve start-of-turn abilities before the rule-based draw.
  result = resolveTurnEffects(result, nextId, 'turn_start')
  if (result.winnerId !== null) return result

  const draw = drawCard(result.players[nextIndex])
  const drawnPlayers = [...result.players] as [Player, Player]
  drawnPlayers[nextIndex] = draw.player
  return captureFrame({
    ...result,
    players: drawnPlayers,
    winnerId: draw.deckOut ? currentId : null,
  }, '次のプレイヤーがカードをドロー')
}
