import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { safeToFree, showable, watchStorage } = appModule('runtime/storageFree')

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

test('newer figures leave the rows where the person sees them', () => {
  const cache = (id, bytes) => item(id, { category: 'build-cache', thread: 'done', bytes })
  const first = safeToFree([cache('a', 300), cache('b', 200)])
  const order = first.groups.flatMap((group) => group.items.map((entry) => entry.id))
  const next = safeToFree([cache('b', 900), cache('c', 800), cache('a', 300)], order)
  assert.deepEqual(
    next.groups[0].items.map((entry) => entry.id),
    ['a', 'b', 'c'],
  )
})

const figures = (extra) => ({ items: [], measuredAt: 1, measuring: false, checksOnFree: true, ...extra })
/** Watches a host answering `answers` in turn, with what was called and shown. */
async function watch(answers, held = false) {
  const calls = []
  const shown = []
  const failed = []
  const stop = watchStorage(
    async (method) => {
      calls.push(method)
      const answer = answers.shift()
      if (answer instanceof Error) throw answer
      return answer
    },
    held,
    (snapshot) => shown.push(snapshot),
    (reason) => failed.push(reason.message),
  )
  const settle = () => new Promise((resolve) => setImmediate(resolve))
  await settle()
  return { calls, shown, failed, stop, settle }
}

test('old figures show at once and are read again until the new measurement is done', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const run = await watch([figures({ measuring: true }), figures({ measuredAt: 2 })])
  assert.deepEqual(run.calls, ['storage.snapshot'])
  assert.equal(run.shown[0].measuredAt, 1)
  t.mock.timers.tick(3000)
  await run.settle()
  assert.equal(run.shown[1].measuredAt, 2)
  t.mock.timers.tick(30_000)
  assert.equal(run.calls.length, 2)
  run.stop()
})

test('a host that never measured, or an older one, is measured before anything is offered', async () => {
  for (const first of [figures({ measuredAt: 0, measuring: true }), figures({ checksOnFree: undefined })]) {
    assert.equal(showable(first), null)
    const run = await watch([first, figures({ measuredAt: 5 })])
    assert.deepEqual(run.calls, ['storage.snapshot', 'storage.measure'])
    assert.deepEqual(
      run.shown.map((snapshot) => snapshot.measuredAt),
      [5],
    )
    run.stop()
  }
})

test('a failed read is reported, and tried again only while figures are on screen', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const offline = await watch([new Error('offline')])
  t.mock.timers.tick(3000)
  assert.deepEqual([offline.failed, offline.calls.length], [['offline'], 1])
  const held = await watch([new Error('offline'), figures()], true)
  t.mock.timers.tick(3000)
  await held.settle()
  assert.equal(held.shown.length, 1)
})
