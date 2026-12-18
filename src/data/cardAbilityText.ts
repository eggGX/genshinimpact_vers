import type { Card } from '../game/types'

/** Display the authored line breaks without splitting inline keyword tags. */
export function splitCardAbilityLines(description: string | undefined): string[] {
  if (!description?.trim()) return ['能力なし']
  return description.split(/\r?\n/).map(text => text.trim()).filter(Boolean)
}

export interface CardAbilityText {
  basic: string
  skill: string
  burst: string
}

type AbilitySection = keyof CardAbilityText

/**
 * Split the authored description for display without changing the card data.
 * Crest definitions can be at the end of the description, after the ability
 * that grants them. Match each definition to its quoted grant, not its position.
 */
export function getCardAbilityText(card: Card): CardAbilityText {
  const description = card.description?.trim() ?? ''
  const found = [...description.matchAll(/【(?:元素(スキル|爆発)(?:：[^】]*)?|クレスト(?:：([^】]+))?)】/g)]
  if (!found.length) return { basic: description, skill: '', burst: '' }

  const sections: CardAbilityText = { basic: description.slice(0, found[0].index).trim(), skill: '', burst: '' }
  const crests: { name?: string; text: string; authoredIn: AbilitySection }[] = []
  let active: AbilitySection = 'basic'
  for (const [i, match] of found.entries()) {
    const from = match.index + match[0].length
    const to = found[i + 1]?.index ?? description.length
    const body = description.slice(from, to)
    if (match[1]) {
      active = match[1] === 'スキル' ? 'skill' : 'burst'
      sections[active] = [sections[active], body.trim()].filter(Boolean).join(' ')
    } else {
      crests.push({ name: match[2], text: (match[0] + body).trim(), authoredIn: active })
    }
  }

  const sectionKeys = ['basic', 'skill', 'burst'] as const
  const grants = sectionKeys.flatMap(section =>
    [...sections[section].matchAll(/[「『]クレスト：([^」』]+)[」』]を(?:もつ|持つ|得る|付与する)/g)]
      .map(([, name]) => ({ section, name })),
  )
  const names = new Set(grants.map(grant => grant.name))
  for (const crest of crests) {
    const name = crest.name ?? (names.size === 1 ? grants[0]?.name : undefined)
    const destinations = [...new Set(grants.filter(grant => grant.name === name).map(grant => grant.section))]
    // Unmatched legacy text stays in its authored section rather than disappearing.
    if (!destinations.length) destinations.push(crest.authoredIn)
    for (const section of destinations) {
      sections[section] = [sections[section], crest.text].filter(Boolean).join('\n')
    }
  }
  return sections
}

/** Display only: special costs use rules other than the card's numeric PP/EN fields. */
export function getAbilityCostLabel(card: Card, kind: 'skill' | 'burst'): string {
  if (kind === 'skill') {
    if (!card.elementalSkill) return '—'
    if (card.id === 'C083') return '手札1枚'
    const pp = card.elementalSkill.ppCost ?? 0
    return pp === 0 ? 'コスト：なし' : `PP ${pp}`
  }
  if (!card.elementalBurst) return '—'
  if (card.id === 'C130') return '夜魂値_10'
  return `EN ${card.elementalBurst.energyCost ?? 0}`
}
