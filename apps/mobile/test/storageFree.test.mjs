import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { showable, watchStorage } = appModule('runtime/storageFree')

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
