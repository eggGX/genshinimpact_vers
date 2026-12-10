import { captureFrame } from './presentation'
import type { GameState, Player } from './types'

/** Add generated/copied cards without drawing from the deck. Play and Last Word
 * effects can both call this; overflow does not create a presentation cue. */
export function addCardsToHand(
  state: GameState, ownerId: string, cards: readonly string[], label: string, sourceId?: string,
): GameState {
  const index = state.players.findIndex(player => player.id === ownerId)
  if (index < 0) return state
  const owner = state.players[index]
  const firstSlot = owner.hand.length
  const added = cards.slice(0, Math.max(0, 9 - firstSlot))
  if (!added.length) return state
  const players = [...state.players] as [Player, Player]
  players[index] = { ...owner, hand: [...owner.hand, ...added] }
  return captureFrame({ ...state, players }, label, undefined, sourceId,
    { ownerId, firstSlot, count: added.length, ...(sourceId ? { sourceId } : {}) })
}
