import { getCard } from '../../src/data/cardRegistry.ts'
import { beginPresentation, captureFrame, compactPresentationFrames, isAbilityCue, withoutPresentation } from '../../src/game/presentation.ts'
import type { GameState, HandAdditionCue } from '../../src/game/types.ts'
import { applyOnlineAction, type OnlineAction } from './matchActions.ts'

export interface RecordedOnlineFrame {
  label: string
  state: GameState
  triggerSourceId?: string
  handAddition?: HandAdditionCue
}
export interface RecordedOnlineEvent {
  revision: number
  actorId: string
  title: string
  /** A played card is public information; never expose unplayed hand cards. */
  playedCardId?: string
  abilityCardId?: string
  abilityKind?: 'skill' | 'burst'
  frames: RecordedOnlineFrame[]
}

function actionTitle(state: GameState, action: OnlineAction): string {
  const actor = state.players.find(p => p.id === state.currentPlayerId)
  const prefix = actor?.name ?? 'プレイヤー'
  switch (action.type) {
    case 'play':
      return `${prefix}：${getCard(actor?.hand[action.handIndex] ?? '')?.name ?? 'カード'}をプレイ`
    case 'ability': {
      const follower = actor?.field.find(f => f.instanceId === action.followerId)
      return `${prefix}：${getCard(follower?.cardId ?? '')?.name ?? 'キャラクター'}の元素${action.kind === 'skill' ? 'スキル' : '爆発'}`
    }
    case 'attackFollower': {
      const attacker = actor?.field.find(f => f.instanceId === action.attackerId)
      const opponent = state.players.find(p => p.id !== state.currentPlayerId)
      const target = opponent?.field.find(f => f.instanceId === action.targetId)
      return `${prefix}：${getCard(attacker?.cardId ?? '')?.name ?? 'フォロワー'}が${getCard(target?.cardId ?? '')?.name ?? '敵'}を攻撃`
    }
    case 'attackLeader': {
      const attacker = actor?.field.find(f => f.instanceId === action.attackerId)
      return `${prefix}：${getCard(attacker?.cardId ?? '')?.name ?? 'フォロワー'}がリーダーを攻撃`
    }
    case 'endTurn': return `${prefix}：ターン終了`
  }
}

/** Record the engine's actual resolution, not reconstructed or guessed damage. */
export function recordOnlineAction(state: GameState, action: OnlineAction, revision: number):
  { next: GameState; event: RecordedOnlineEvent } {
  const title = actionTitle(state, action)
  // Only reveal the actual card being played, never another hand card.
  const actor = state.players.find(p => p.id === state.currentPlayerId)
  const playedCardId = action.type === 'play' ? actor?.hand[action.handIndex] : undefined
  const abilityCardId = action.type === 'ability' ? actor?.field.find(f => f.instanceId === action.followerId)?.cardId : undefined
  const initial = beginPresentation(state)
  const traced = applyOnlineAction(initial, action)
  if (traced === initial) throw new Error('実行できない操作です')
  const next = withoutPresentation(traced)
  const captured = captureFrame(traced, title)
  const compact = compactPresentationFrames(state, captured.presentationFrames ?? [])
  // Keep the announcement and its result together in bounded room history.
  // Otherwise the browser could replay a draw/damage before its queued cue.
  const maxFrames = 8
  const keep = new Set<number>(compact.length ? [compact.length - 1] : [])
  const keepPair = (a: number, b: number) => {
    const group = [a, b].filter(i => i >= 0 && i < compact.length && !keep.has(i))
    if (keep.size + new Set(group).size <= maxFrames) group.forEach(i => keep.add(i))
  }
  for (let i = 0; i < compact.length; i++) {
    if (compact[i].handAddition) {
      const cue = compact.slice(0, i).findLastIndex(isAbilityCue)
      keepPair(cue, i)
    }
  }
  for (let i = 0; i < compact.length; i++) {
    if (isAbilityCue(compact[i])) keepPair(i, i + 1)
  }
  const turnBoundary = compact.findIndex(frame => frame.state.turn !== state.turn ||
    frame.state.currentPlayerId !== state.currentPlayerId)
  if (turnBoundary >= 0) keepPair(turnBoundary - 1, turnBoundary)
  for (let i = 0; keep.size < maxFrames && i < maxFrames; i++) {
    keep.add(Math.round(i * (compact.length - 1) / (maxFrames - 1)))
  }
  const selected = compact.length <= maxFrames ? compact : compact.filter((_, index) => keep.has(index))
  return {
    next,
    event: {
      revision,
      actorId: state.currentPlayerId,
      title,
      ...(playedCardId ? { playedCardId } : {}),
      ...(abilityCardId && action.type === 'ability' ? { abilityCardId, abilityKind: action.kind } : {}),
      frames: [
        { label: `${title}：効果を解決中`, state: withoutPresentation(state) },
        ...selected.map(frame => ({label:frame.label,state:frame.state,
          ...(frame.triggerSourceId ? {triggerSourceId:frame.triggerSourceId} : {}),
          ...(frame.handAddition ? {handAddition:frame.handAddition} : {})})),
      ],
    },
  }
}
