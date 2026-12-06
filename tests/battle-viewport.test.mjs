import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const app = read('src/App.tsx')
const css = read('src/App.css')

test('local and online share a browser fullscreen control on the battle screen', () => {
  assert.match(app, /ref=\{battleScreenRef\}\s+className=\{\['game','game--battle','game--battle-fit'/)
  assert.match(app, /document\.fullscreenElement === battleScreenRef\.current/)
  assert.match(app, /battleScreenRef\.current\.requestFullscreen\(\)/)
  assert.match(app, /document\.exitFullscreen\(\)/)
  assert.match(app, /document\.addEventListener\('fullscreenchange', sync\)/)
  assert.match(app, /aria-pressed=\{battleFullscreen\}/)
})

test('desktop battle card, leader, and hand sizes respond to viewport height', () => {
  assert.match(css, /\.game--battle-fit:fullscreen/)
  assert.match(css, /@media \(min-width:761px\)/)
  assert.match(css, /\.game--battle-fit \.field-card:has\(\.card-artwork\)/)
  assert.match(css, /\.game--battle-fit \.hand-card:has\(\.card-artwork\)/)
  assert.match(css, /@media \(min-width:761px\) and \(max-height:740px\)/)
  assert.match(css, /overflow-y:auto/)
})

test('fullscreen does not change card targeting or the engine attack actions', () => {
  assert.match(app, /onPointerDown=\{!isOpponent \? event => startAttackDrag/)
  assert.match(app, /onPointerDown=\{event => startHandDrag\(event, index\)\}/)
  assert.match(app, /onlineSend\(\{type:'attackFollower',attackerId,targetId\}\)/)
  assert.match(app, /attackFollower\(previous, attackerId, targetId\)/)
})

test('crests and new followers cannot increase desktop battlefield height', () => {
  assert.match(css, /\.game--battle-fit \{\s*height:100dvh;/)
  assert.match(css, /\.game--battle-fit \.player-effects \{[\s\S]*?flex-wrap:nowrap;overflow-x:auto;overflow-y:hidden;/)
  assert.match(css, /\.game--battle-fit \.crest-tray-icons \{flex-wrap:nowrap;/)
  assert.match(css, /\.game--battle-fit \.field \{\s*display:grid;[\s\S]*?grid-template-rows:minmax\(0,1fr\) 16px minmax\(0,1fr\)/)
  assert.match(css, /\.game--battle-fit \.card-slot \{[\s\S]*?min-height:0;[\s\S]*?height:100%/)
  assert.match(css, /\.game--battle-fit \.follower-wrapper>div:not\(\.follower-aura-icons\)/)
})

test('online battle history does not create extra height when actions accumulate', () => {
  assert.match(css, /\.game--battle-fit:has\(> \.online-latest-action\)/)
  assert.match(css, /\.game--battle-fit > \.online-action-history\[open\] ol/)
  assert.match(css, /max-height:160px;overflow-y:auto/)
})

test('destroyed followers linger for an impact frame and then dissolve without remaining targetable', () => {
  assert.match(app, /const deathPreviousFields = new Map<string, Follower\[\]>\(\)/)
  assert.match(app, /const destroyed = destroyedFollowerIds\(oldPlayer, newPlayer\)/)
  assert.match(app, /oldPlayer\.field\.filter\(f => remaining\.has\(f\.instanceId\) \|\| destroyed\.has\(f\.instanceId\)\)/)
  assert.match(app, /currentById\.get\(before\.instanceId\) \?\? before/)
  assert.match(app, /dying: !currentById\.has\(before\.instanceId\)/)
  assert.match(app, /if \(!dying\) return renderFollower\(follower, isOpponent\)/)
  assert.match(app, /className="follower-wrapper battle-destroying" data-pixi-id=\{follower\.instanceId\} aria-hidden="true"/)
  assert.match(app, /animationDuration: \`\$\{playbackDelay\}ms\`/)
  assert.match(app, /className="battle-destruction-flash"/)
  assert.match(css, /@keyframes battle-destruction-impact/)
  assert.match(css, /@keyframes battle-destruction-exit/)
  assert.match(css, /pointer-events:none;/)
})

test('compact and full-bleed battle tracks share the wide viewport breakpoint', () => {
  const stable = css.slice(css.indexOf('/* Stable-height desktop battle layout.'), css.indexOf('/* A follower stays'))
  assert.equal(
    [...stable.matchAll(/^@media \(min-width:(\d+)px\) and \(min-height:(\d+)px\)/gm)]
      .map(match => [match[1],match[2]].join('x')).join(','),
    '900x640,900x640,900x640',
    'both local and online use normal scroll layout below the desktop size',
  )
  assert.match(css, /\/\* Shadowverse-inspired full-bleed duel[\s\S]*?\*\/\s*@media \(min-width:900px\) and \(min-height:640px\)/)
})
