import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const app = read('src/App.tsx')
const css = read('src/App.css')
const engine = read('src/game/engine.ts')

test('drag uses pointer capture and requires deliberate movement', () => {
  assert.match(app, /event\.currentTarget\.setPointerCapture\(event\.pointerId\)/)
  assert.match(app, /Math\.hypot\(event\.clientX - pointer\.startX, event\.clientY - pointer\.startY\) < 10/)
  assert.match(app, /onPointerDown=\{!isOpponent \? event => startAttackDrag/)
  assert.match(app, /onPointerMove=\{!isOpponent \? moveAttackDrag/)
  assert.match(app, /onPointerUp=\{!isOpponent \? event => finishAttackDrag/)
  assert.match(app, /onPointerCancel=\{!isOpponent \? event => finishAttackDrag\(event, true\)/)
})

test('dragging onto enemy leader portrait or follower uses existing combat actions', () => {
  assert.match(app, /data-attack-drop="leader"/)
  assert.match(app, /data-attack-drop=\{isOpponent \? follower\.instanceId : undefined\}/)
  assert.match(app, /document\.elementFromPoint\(x, y\)\?\.closest/)
  assert.match(app, /onlineSend\(\{ type: 'attackLeader', attackerId: pointer\.attackerId \}\)/)
  assert.match(app, /onlineSend\(\{ type: 'attackFollower', attackerId: pointer\.attackerId, targetId: target \}\)/)
  assert.match(app, /animateAction\(previous => attackLeader\(previous, pointer\.attackerId\)/)
  assert.match(app, /animateAction\(previous => attackFollower\(previous, pointer\.attackerId, target\)/)
  assert.match(engine, /export function attackFollower\(/)
  assert.match(engine, /export function attackLeader\(/)
})

test('invalid drops do not attack and native click still works', () => {
  assert.match(app, /if \(!target\) return/)
  assert.match(app, /if \(cancelled \|\| !onlineCanAct \|\| game\.winnerId !== null\) return/)
  assert.match(app, /if \(suppressDraggedClick\.current\) return/)
  assert.match(app, /handleSelectAttacker\(follower\)/)
  assert.match(app, /onClick=\{handleAttackLeader\}/)
  assert.match(css, /\.field-card\.can-attack\{touch-action:none/)
  assert.match(css, /\.attack-drag-ghost\{[\s\S]*?pointer-events:none/)
})

test('guard, stealth, intimidate and rush checks are reused for drag drop', () => {
  assert.match(app, /target\.keywords\.includes\('intimidate'\)/)
  assert.match(app, /target\.keywords\.includes\('stealth'\)/)
  assert.match(app, /isGuarded\(opponent\)/)
  assert.match(app, /attacker\.keywords\.includes\('plunge_attack'\)/)
  assert.match(app, /attacker\.keywords\.includes\('rush_only'\)/)
  assert.match(app, /canFollowerAttack\(attacker\)/)
})

test('attack playback lunges the actual attacking follower before resolved hits', () => {
  assert.match(app, /attackingFollowerId = playback\.attackerId \?\? source\?\.instanceId/)
  assert.match(app, /attackingFollowerId === follower\.instanceId \? 'battle-attacker'/)
  assert.match(app, /'フォロワー攻撃', undefined, undefined, attackerId/)
  assert.match(app, /'リーダー攻撃', undefined, undefined, attackerId/)
  assert.match(css, /\.game--animating \.follower-wrapper\.battle-attacker \.field-card/)
  assert.match(css, /@keyframes battle-attack-lunge/)
})

test('snapshot damage and shield loss display hit effects without changing the game engine', () => {
  assert.match(app, /const damagedFollowers = new Map/)
  assert.match(app, /const damagedLeaders = new Map/)
  assert.match(app, /follower\.health < old\.health/)
  assert.match(app, /shieldAfter < shieldBefore/)
  assert.match(app, /battle-float-number--/)
  assert.match(css, /@keyframes battle-damage-shake/)
  assert.match(css, /@keyframes battle-number-rise/)
  assert.match(css, /prefers-reduced-motion:reduce/)
})

test('seven element hit visuals use recorded target changes and respect reduced motion', () => {
  for (const element of ['pyro','hydro','cryo','electro','anemo','geo','dendro']) {
    assert.ok(css.includes(`.elemental-hit--${element} {`), `Missing ${element} effect`)
  }
  assert.match(app, /function hitElementForPlayback\(/)
  assert.match(app, /hitElements\.set\(follower\.instanceId, element\)/)
  assert.match(app, /hitElements\.set\(newPlayer\.id, element\)/)
  assert.match(app, /elemental-hit--\$\{hitElements\.get\(follower\.instanceId\)\}/)
  assert.match(css, /@keyframes elemental-hit-spark/)
  assert.match(css, /@keyframes elemental-hit-wave/)
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)/)
})

test('leader damage animates the portrait without changing the leader positioning transform', () => {
  assert.match(css, /\.leader\.leader-damaged > \.leader-avatar \{\s*animation: battle-leader-damage/)
  assert.match(css, /\.leader\.leader-hit:not\(\.leader-damaged\) > \.leader-avatar \{\s*animation: battle-leader-impact/)
  assert.doesNotMatch(css, /\.leader\.leader-(?:hit|damaged)\s*\{\s*animation:/)
})

test('hover previews never change the pinned ability source', () => {
  const field = app.slice(app.indexOf('const canPinAbilitySource'), app.indexOf('const canPinAbilitySource') + 7600)
  assert.match(field, /onMouseEnter=\{\(\) => setInspectedCard/)
  assert.match(field, /else if \(canPinAbilitySource && !selectedAbility\) \{[\s\S]*?setAbilityFocusId\(follower\.instanceId\)/)
  assert.match(field, /disabled=\{!canPinAbilitySource && !canAttack/)
  assert.match(field, /aria-pressed=\{canPinAbilitySource \? isPinnedAbilitySource/)
  assert.equal(app.match(/setAbilityFocusId\(follower\.instanceId\)/g)?.length,1)
})
