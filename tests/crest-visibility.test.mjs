import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const app = read('src/App.tsx')
const crest = read('src/components/CrestIcons.tsx')
const server = read('server/src/index.ts')

test('both leaders see public crests in the battle interface', () => {
  assert.ok(app.includes('<CrestIcons crests={opponent.crests} ownerName={opponent.name} placement="below" />'))
  assert.ok(app.includes('<CrestIcons crests={currentPlayer.crests} ownerName={currentPlayer.name} placement="above" />'))
  assert.ok(server.includes('crests: player.crests ?? []'))
  assert.ok(app.includes('crests: p.crests ?? []'))
})

test('crest icons show artwork or elemental fallback, turns and details', () => {
  for (const item of ['getCardArtwork(id)', '<ElementIcon element={element}', 'crest-turn-count', 'aria-expanded=', 'onClick={() => setSelected', 'active.effect', 'active.crest.usedElements']) {
    assert.ok(crest.includes(item), 'Missing feature: ' + item)
  }
})


test('five crest sockets remain visible before any crest is gained', () => {
  const css = read('src/components/CrestIcons.css')
  assert.doesNotMatch(crest, /if \(!crests\.length\) return null/)
  assert.match(crest, /Math\.max\(5, entries\.length\)/)
  assert.match(crest, /className="crest-empty-slot"/)
  assert.match(crest, /const entry = entries\[index\]/)
  assert.match(crest, /if \(!entry\) return/)
  assert.match(css, /\.crest-empty-slot/)
  assert.match(css, /pointer-events:none/)
})

import { after } from 'node:test'
import { createServer } from 'vite'

const vite = await createServer({
  server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error',
})
after(async () => { await vite.close() })
const { getCrestDisplay } = await vite.ssrLoadModule('/src/data/crestDisplay.ts')

test('new god crests resolve to Japanese names, card elements and the correct individual effect', () => {
  const displayed = [
    ['archon-zhongli', '岩神・鍾離', 'geo', 'C126', '手札が2枚以下'],
    ['archon-raiden-eye', '神変・悪曜開眼', 'electro', 'C127', '雷元素1ダメージ'],
    ['archon-nahida-mark', '所聞遍計', 'dendro', 'C128', '1ターンに1回'],
    ['archon-nahida-domain', '心景幻成', 'dendro', 'C128', '発動上限+1'],
    ['archon-furina-salon', 'サロン・ソリティア', 'hydro', 'C129', 'リーダーを1回復'],
    ['archon-furina-carnival', '万民のカルナバル', 'hydro', 'C129', '発動回数上限なし'],
    ['archon-mavuika-crest', '名を称える刻', 'pyro', 'C130', '炎元素3ダメージ'],
  ]
  for (const [id, name, element, sourceId, fragment] of displayed) {
    const shown = getCrestDisplay(id)
    assert.deepEqual({ name: shown.name, element: shown.element, sourceId: shown.sourceId },
      { name, element, sourceId }, id)
    assert.ok(shown.effect.includes(fragment), id)
    assert.doesNotMatch(shown.effect, /【ファンファーレ】|【元素スキル|【元素爆発|\n/)
  }
})

test('existing crest names and rules text remain available', () => {
  const result = getCrestDisplay('C034')
  assert.equal(result.name, '公演、開始♪')
  assert.equal(result.sourceId, 'C034')
  assert.match(result.effect, /【クレスト】/)
})
