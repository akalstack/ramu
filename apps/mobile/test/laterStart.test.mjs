import { test } from 'node:test'
import assert from 'node:assert/strict'
import { settleLater } from '../src/runtime/laterStart.ts'

const ids = { none: 'standalone', raw: (id) => id.slice('host:'.length), scoped: (id) => `host:${id}` }
const host = (project, options = {}) => {
  const asked = []
  return {
    asked,
    route: async () => (asked.push('route'), project),
    options: async (id) => (asked.push(id), options),
  }
}
const item = (later, projectId = ids.none) => ({ later, projectId, text: 'Fix sign-up\nmore' })

test('Auto works in the project the host chooses, as that project is set up now', async () => {
  const away = host('shop', { defaultCheckoutMode: 'worktree', branchNaming: 'fixed', branchPrefix: 'me/' })
  const start = await settleLater(item('project'), away, ids)
  assert.deepEqual(away.asked, ['route', 'shop'])
  assert.equal(start.projectId, 'host:shop')
  assert.equal(start.checkout, 'worktree')
  assert.equal(start.branchPrefix, 'me/')
  assert.equal(start.branchNaming.prompt, 'Fix sign-up\nmore')
  // Decided, so a retry does not ask again.
  assert.ok('later' in start && start.later === undefined)
})

test('Auto starts in no project when no single one fits', async () => {
  const away = host(null)
  assert.deepEqual(await settleLater(item('project'), away, ids), {
    projectId: 'standalone',
    checkout: 'current',
    later: undefined,
  })
  assert.deepEqual(away.asked, ['route'])
})

test('a chosen project is kept, and a worktree it cannot have falls back as it does online', async () => {
  const away = host('other', { defaultCheckoutMode: 'worktree', worktreeUnavailable: 'No repository' })
  assert.deepEqual(await settleLater(item('checkout', 'host:shop'), away, ids), {
    projectId: 'host:shop',
    checkout: 'current',
    later: undefined,
  })
  assert.deepEqual(away.asked, ['shop'])
})

test('nothing is decided while the host cannot answer', async () => {
  const away = { route: async () => Promise.reject(new Error('offline')), options: async () => ({}) }
  await assert.rejects(settleLater(item('project'), away, ids), /offline/)
})
