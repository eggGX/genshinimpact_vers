import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const vite = await createServer({
  server: { middlewareMode: true, hmr: false },
  appType: 'custom', logLevel: 'error',
})
after(async () => { await vite.close() })
const { destroyedFollowerIds } = await vite.ssrLoadModule('/src/game/presentation.ts')

test('a returned follower is not destroyed even with an existing copy in the graveyard', () => {
  const follower = { instanceId: 'f1', cardId: 'C124' }
  const before = { field: [follower], hand: [], graveyard: ['C124'] }
  const after = { field: [], hand: ['C124'], graveyard: ['C124'] }
  assert.deepEqual([...destroyedFollowerIds(before, after)], [])
})

test('a destroyed follower is counted once even with another copy on the field', () => {
  const f1 = { instanceId: 'f1', cardId: 'C124' }
  const f2 = { instanceId: 'f2', cardId: 'C124' }
  const before = { field: [f1, f2], graveyard: ['C124'] }
  const after = { field: [f2], graveyard: ['C124', 'C124'] }
  assert.deepEqual([...destroyedFollowerIds(before, after)], ['f1'])
})

test('a transformed follower is not destroyed when replaced on the field', () => {
  const before = { field: [{ instanceId: 'f1', cardId: 'C124' }], graveyard: [] }
  const after = { field: [{ instanceId: 'f2', cardId: 'C125' }], graveyard: [] }
  assert.deepEqual([...destroyedFollowerIds(before, after)], [])
})
