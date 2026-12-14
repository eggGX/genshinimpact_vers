import type { ElementType } from '../game/types'

/** Shared metadata for the eight individual transparent element images. */
export interface ElementVisual {
  label: string
  symbol: string
  color: string
  image: string
}

export const ELEMENT_VISUALS: Readonly<Record<ElementType, ElementVisual>> = {
  none:    { label: '無元素', symbol: '◇', color: '#e4e5ef', image: '/elements/none.png' },
  pyro:    { label: '炎', symbol: '炎', color: '#f07e63', image: '/elements/pyro.png' },
  hydro:   { label: '水', symbol: '水', color: '#6bc9f1', image: '/elements/hydro.png' },
  cryo:    { label: '氷', symbol: '氷', color: '#a1e4f0', image: '/elements/cryo.png' },
  electro: { label: '雷', symbol: '雷', color: '#cba0f2', image: '/elements/electro.png' },
  anemo:   { label: '風', symbol: '風', color: '#89e3ca', image: '/elements/anemo.png' },
  geo:     { label: '岩', symbol: '岩', color: '#edc575', image: '/elements/geo.png' },
  dendro:  { label: '草', symbol: '草', color: '#a7d782', image: '/elements/dendro.png' },
}

export function getElementVisual(element: ElementType): ElementVisual {
  return ELEMENT_VISUALS[element]
}
