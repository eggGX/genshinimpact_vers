import type { Player } from './types'

export const MAX_HAND_SIZE = 9

/** Transfer a real draw from the top of the deck. Overflow is not destruction. */
export function drawDeckCard(player: Player): { player: Player; deckOut: boolean } {
  const [card, ...deck] = player.deck
  if (card === undefined) return { player, deckOut: true }
  return {
    deckOut: false,
    player: player.hand.length >= MAX_HAND_SIZE
      ? { ...player, deck, graveyard: [...player.graveyard, card],
          overflowDrawCount: (player.overflowDrawCount ?? 0) + 1 }
      : { ...player, deck, hand: [...player.hand, card] },
  }
}

export const drawDeckCardIntoPlayer = (player: Player): Player => drawDeckCard(player).player
