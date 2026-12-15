import assert from 'node:assert/strict'
import { test, after } from 'node:test'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' })
after(() => vite.close())
const { soundIsEnabled, isSoundCue, playGameSound } = await vite.ssrLoadModule('/src/audio/gameSound.ts')
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')

test('effects default to off and are safe in a renderer without audio', () => {
  assert.equal(soundIsEnabled(), false)
  assert.doesNotThrow(() => playGameSound('enter'))
  assert.equal(isSoundCue('__proto__'), false)
  assert.equal(isSoundCue('silent'), false)
})

test('menu and battle effects are separate and do not require soundtrack assets', () => {
  for (const cue of ['tap','open','back','enter','confirm','warn','save','shuffle','draw','handAdd','place',
    'attack','damage','shield','heal','break','ability','burst','reaction','turn','opponentTurn','win','loss']) {
    assert.equal(isSoundCue(cue), true, cue)
  }
  const app=read('src/App.tsx')
  assert.match(app,/isAbilityCue\(activeHandFrame\)[\s\S]*playGameSound\(/)
  assert.match(app,/startDrawFlights[\s\S]*playGameSound\(flights\[0\]\.addedSlot/)
  assert.match(app,/winner\.id === currentPlayer\.id \? 'win' : 'loss'/)
  assert.doesNotMatch(read('src/audio/gameSound.ts'), /https?:|fetch\(/)
})
