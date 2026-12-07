import { test } from 'node:test'
import assert from 'node:assert/strict'
import { homeTodayCounts } from '../src/runtime/homeStrip.ts'
import { OPEN_ON_KEY, openOnOf, placeToKeep, placeToOpen } from '../src/runtime/openOn.ts'

const chat = (id, lastActiveAt = 1000) => ({ id, taskId: id, computerId: 'mac', status: 'running', lastActiveAt })
const none = () => false

test('Open Ramu on starts on Ramu’s chat unless Where you left off was chosen', () => {
  assert.equal(OPEN_ON_KEY, 'open-on')
  assert.equal(openOnOf(undefined), 'ramu')
  assert.equal(openOnOf(''), 'ramu')
  assert.equal(openOnOf('last'), 'last')
})

test('only tabs and threads are kept as the place to come back to', () => {
  for (const path of ['/', '/work', '/needs-you', '/more', '/more/settings', '/more/pulls', '/chat/mac%3Atask'])
    assert.equal(placeToKeep(path), path)
  for (const path of ['/welcome', '/pair', '/chat/mac%3Atask/changes', '/settings', '/settings/appearance', '/new'])
    assert.equal(placeToKeep(path), null)
})

test('Where you left off reopens the saved place, unless a link opened something or the phone has no host', () => {
  const start = { openOn: 'last', saved: '/chat/mac%3Atask', path: '/', hosts: 1 }
  assert.equal(placeToOpen(start), '/chat/mac%3Atask')
  assert.equal(placeToOpen({ ...start, openOn: 'ramu' }), null)
  assert.equal(placeToOpen({ ...start, path: '/chat/mac%3Aother' }), null)
  assert.equal(placeToOpen({ ...start, hosts: 0 }), null)
  assert.equal(placeToOpen({ ...start, saved: null }), null)
  assert.equal(placeToOpen({ ...start, saved: '/' }), null)
  assert.equal(placeToOpen({ ...start, saved: '/welcome' }), null)
})

test("An empty home chat counts what needs you, what runs besides Ramu's own chats and what finished since the last visit", () => {
  const model = {
    running: [chat('ramu'), chat('task')],
    completed: [chat('done', 2000), chat('earlier', 100)],
  }
  assert.deepEqual(
    homeTodayCounts(model, 2, 1500, (row) => row.id === 'ramu'),
    { needsYou: 2, running: 1, finished: 1 },
  )
  assert.deepEqual(homeTodayCounts({ running: [], completed: [] }, 0, 0, none), {
    needsYou: 0,
    running: 0,
    finished: 0,
  })
})
