import type { Card } from '../game/types'
import { getCard } from './cardRegistry'

/** Direct links to individual cards explicitly involved in a printed effect.
 * Keep this display-only: random choices by region, element, and similar
 * rules do not become links to the whole candidate pool. */
export const CARD_RELATION_TARGETS: Readonly<Record<string, readonly string[]>> = {
  C005: ['C001'], // ヒルチャール強襲
  C007: ['neutral-dove'],
  C019: ['token-baron-bunny'],
  C020: ['token-guoba'],
  C024: ['token-funny-hat-cat'], // リネ and his transformation
  C033: ['C001'],
  C037: ['token-hydro-pressure-device'],
  C038: ['token-hydro-phantom'],
  C039: ['token-hydro-jellyfish'],
  C047: ['token-cryo-cicin'],
  C053: ['token-cryo-ice-lotus'],
  C054: ['token-cryo-itzpapa'],
  C060: ['token-oz'],
  C062: ['token-electro-cicin'],
  C064: ['token-oz'],
  C069: ['token-sesshou-sakura'],
  C075: ['token-surprising-cat-box'],
  C077: ['C001'],
  C095: ['token-jade-screen'],
  C097: ['token-spinning-turbo'],
  C098: ['token-tamoto'],
  C100: ['token-solar-isotoma'],
  C105: ['token-yuegui-jumping'],
  C106: ['token-collei-amber'],
  C108: ['token-dendro-spirit'],
  C109: ['token-yuegui-throwing'],
  C112: ['dendro-core'],
  C114: ['token-lumidouce-vial'],
  C116: ['C001'],
  C122: ['token-mora'],
  C124: ['dendro-core', 'token-bountiful-core'],
  C125: ['token-archon-stormeye'],
  C126: ['token-archon-stone-stele'],
  C127: ['token-musou-no-hitotachi'],
  C129: ['token-furina-ushe', 'token-furina-chevalmarin', 'token-furina-crabaletta'],
  'token-funny-hat-cat': ['C024'], // The Cat explicitly transforms back into Lyney.
}

const targetsBySource = new Map(Object.entries(CARD_RELATION_TARGETS))
const sourcesByTarget = new Map<string, string[]>()
for (const [sourceId, targetIds] of targetsBySource) {
  for (const targetId of targetIds) {
    const sources = sourcesByTarget.get(targetId) ?? []
    sources.push(sourceId)
    sourcesByTarget.set(targetId, sources)
  }
}

export function getRelatedCards(cardId: string): Card[] {
  const card = getCard(cardId)
  if (!card) return []
  // A token lists only cards named by its own effects, not its parents.
  // Returning to the previous detail uses the view history independently.
  const incoming = card.token ? [] : (sourcesByTarget.get(cardId) ?? [])
  const ids = new Set([...(targetsBySource.get(cardId) ?? []), ...incoming])
  ids.delete(cardId)
  return [...ids].flatMap(id => {
    const card = getCard(id)
    return card ? [card] : []
  })
}
