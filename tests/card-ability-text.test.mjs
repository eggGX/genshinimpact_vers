import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const vite = await createServer({
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
  logLevel: 'error',
})
after(async () => { await vite.close() })
const { getCardAbilityText, splitCardAbilityLines } = await vite.ssrLoadModule('/src/data/cardAbilityText.ts')
const { getCard } = await vite.ssrLoadModule('/src/data/cardRegistry.ts')

test('card detail splits only authored newlines, not inline keywords or quoted effects', () => {
  const c030 = getCard('C030')
  const c091 = getCard('C091')
  assert.deepEqual(splitCardAbilityLines(getCardAbilityText(c030).basic), [c030.description])
  assert.deepEqual(splitCardAbilityLines(getCardAbilityText(c091).basic), c091.description.split('\n'))
  assert.deepEqual(splitCardAbilityLines('【守護】\n【ラストワード】1ダメージ。'), ['【守護】', '【ラストワード】1ダメージ。'])
})

test('separate base, skill, and burst without losing inner keyword tags', () => {
  const card = {
    description: '【疾走】【ファンファーレ】1枚引く。【元素スキル：炎の技】PP1：自身に【元素攻撃：炎】を付与。【元素爆発：炎の奥義】エネルギー3：敵に3ダメージ。',
  }
  const result = getCardAbilityText(card)
  assert.equal(result.basic, '【疾走】【ファンファーレ】1枚引く。')
  assert.equal(result.skill, 'PP1：自身に【元素攻撃：炎】を付与。')
  assert.equal(result.burst, 'エネルギー3：敵に3ダメージ。')
})

test('real legendary abilities stay readable in dedicated sections', () => {
  for (const id of ['C023', 'C040', 'C055', 'C070']) {
    const card = getCard(id)
    assert.ok(card?.elementalSkill, id + ' must have skill')
    assert.ok(card?.elementalBurst, id + ' must have burst')
    const text = getCardAbilityText(card)
    assert.ok(!text.basic.includes('【元素スキル'), id + ' basic contains skill')
    assert.ok(!text.basic.includes('【元素爆発'), id + ' basic contains burst')
    assert.ok(text.skill.length > 0, id + ' missing skill detail')
    assert.ok(text.burst.length > 0, id + ' missing burst detail')
  }
})

test('basic-only cards preserve their original description unchanged', () => {
  for (const id of ['C001', 'C044']) {
    const card = getCard(id)
    const text = getCardAbilityText(card)
    assert.equal(text.basic, card.description?.trim() ?? '')
    assert.equal(text.skill, '')
    assert.equal(text.burst, '')
  }
})

test('all authored crest descriptions are shown under their specific granting effect', async () => {
  const { getAllCards } = await vite.ssrLoadModule('/src/data/cardRegistry.ts')
  const expected = {
    C010: ['basic'], C015: ['basic'], C034: ['skill'],
    C045: ['basic'], C053: ['burst'], C099: ['burst'],
    C124: ['basic'], C126: ['basic'], C127: ['skill'],
    C129: ['skill', 'burst'], C130: ['skill'],
  }
  const marker = /【クレスト(?:：[^】]+)?】/g
  const checked = []
  for (const card of getAllCards()) {
    const original = card.description ?? ''
    if (![...original.matchAll(marker)].length) continue
    checked.push(card.id)
    assert.ok(expected[card.id], `Specify where the crest for ${card.id} is granted`)
    const sections = getCardAbilityText(card)
    const actual = Object.entries(sections).flatMap(([kind, text]) => [...text.matchAll(marker)].map(() => kind))
    assert.deepEqual(actual, expected[card.id], card.name)
    for (const [, heading] of original.matchAll(/(【クレスト(?:：[^】]+)?】)/g)) {
      assert.equal(Object.values(sections).join('\n').split(heading).length - 1, 1, card.name)
    }
  }
  assert.deepEqual(checked.sort(), Object.keys(expected).sort())
})

test('Furina’s two crest bodies follow their own grants and do not leak into the other skill', () => {
  const { basic, skill, burst } = getCardAbilityText(getCard('C129'))
  assert.match(basic, /ラストワード/)
  assert.doesNotMatch(basic, /クレスト/)
  assert.match(skill, /プネウマ[^\n]*ソリティア[^\n]*\n【クレスト：サロン・ソリティア】[^\n]*1回復/)
  assert.match(burst, /万民のカルナバル[^\n]*\n【クレスト：万民のカルナバル】[^\n]*\+1\/\+0/)
  assert.doesNotMatch(skill, /万民のカルナバル/)
  assert.doesNotMatch(burst, /サロン・ソリティア/)
})

test('an unmatched legacy crest remains visible in its original section', () => {
  const { skill, burst } = getCardAbilityText({
    description: '【元素スキル：技】スキル。\n【クレスト】未命名。\n【元素爆発：奥義】爆発。',
  })
  assert.equal(skill, 'スキル。\n【クレスト】未命名。')
  assert.equal(burst, '爆発。')
})
