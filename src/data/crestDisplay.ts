import { getCard } from './cardRegistry'

const archonCrests: Readonly<Partial<Record<string, { cardId: string; name: string; label?: string }>>> = {
  'archon-zhongli': { cardId: 'C126', name: '岩神・鍾離', label: 'クレスト：岩神・鍾離' },
  'archon-raiden-eye': { cardId: 'C127', name: '神変・悪曜開眼', label: 'クレスト：神変・悪曜開眼' },
  'archon-nahida-mark': { cardId: 'C128', name: '所聞遍計' },
  'archon-nahida-domain': { cardId: 'C128', name: '心景幻成' },
  'archon-furina-salon': { cardId: 'C129', name: 'サロン・ソリティア', label: 'クレスト：サロン・ソリティア' },
  'archon-furina-carnival': { cardId: 'C129', name: '万民のカルナバル', label: 'クレスト：万民のカルナバル' },
  'archon-mavuika-crest': { cardId: 'C130', name: '名を称える刻', label: 'クレスト：名を称える刻' },
}

const customTitles: Readonly<Partial<Record<string, string>>> = {
  C034: '公演、開始♪',
  C053: '降衆天華',
  C099: '晴天を衝く霰弾の名射手',
}

export function getCrestDisplay(id: string) {
  const archon = archonCrests[id]
  const sourceId = archon?.cardId ?? id
  const card = getCard(sourceId)
  const description = card?.description?.replace(/\\n/g, '\n')
  const name = archon?.name ?? customTitles[id] ?? card?.name ?? id
  // Archons can have two crests on one card: select only the requested section.
  const marker = archon ? `【${archon.label ?? archon.name}】` : '【クレスト】'
  const effect = archon
    ? description?.split('\n').find(line => line.startsWith(marker))?.slice(marker.length).trim()
    : description?.includes(marker) ? description.slice(description.indexOf(marker)).trim() : undefined
  return { name, sourceId, element: card?.element ?? 'none', effect: effect || 'クレストの効果説明がありません。' }
}
