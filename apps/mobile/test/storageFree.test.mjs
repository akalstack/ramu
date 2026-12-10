import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { safeToFree } = appModule('runtime/storageFree')

const item = (id, extra) => ({
  id,
  label: id,
  path: `/r/${id}`,
  bytes: 100,
  removable: true,
  undo: 'rebuilt',
  ...extra,
})

test('Free up space offers only what is safe after measuring, grouped by what removing it does', () => {
  const items = [
    item('cache', { category: 'build-cache', thread: 'done', work: 'saved' }),
    item('update', { category: 'updates', undo: 'downloaded', bytes: 50 }),
    item('tree', { category: 'worktree', thread: 'active', work: 'unpushed', undo: 'kept-in-git' }),
    item('pinned', { category: 'logs', removable: false }),
  ]
  const plan = safeToFree(items)
  assert.ok(!plan.ids.includes('tree'), 'unpushed work is never offered')
  assert.ok(!plan.ids.includes('pinned'))
  assert.equal(
    plan.bytes,
    plan.ids.reduce((sum, id) => sum + items.find((entry) => entry.id === id).bytes, 0),
  )
  assert.deepEqual(plan.groups.flatMap((group) => group.items.map((entry) => entry.id)).sort(), [...plan.ids].sort())
  assert.equal(plan.asking, items.filter((entry) => entry.removable).length - plan.ids.length)
})

test('a measurement with nothing safe frees nothing', () => {
  const plan = safeToFree([
    item('tree', { category: 'worktree', thread: 'active', work: 'uncommitted', undo: 'kept-in-git' }),
  ])
  assert.deepEqual(plan.ids, [])
  assert.equal(plan.bytes, 0)
  assert.deepEqual(plan.groups, [])
  assert.equal(plan.asking, 1)
})
