import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HOME_RUNNING, homeStrip, homeTodayCounts } from '../src/runtime/homeStrip.ts'
import { OPEN_ON_KEY, openOnOf, placeToKeep, placeToOpen } from '../src/runtime/openOn.ts'

const chat = (id, lastActiveAt = 1000) => ({ id, taskId: id, computerId: 'mac', status: 'running', lastActiveAt })
const none = () => false

test("Ramu's home is quiet when nothing runs and nothing finished since the last visit", () => {
  assert.equal(homeStrip({ running: [], completed: [chat('old', 500)] }, 900, none), null)
})

test("Ramu's home names the newest running threads, counts the rest and what finished since the last visit", () => {
  const running = ['a', 'b', 'c', 'd', 'e'].map((id) => chat(id))
  const strip = homeStrip({ running, completed: [chat('done', 2000), chat('earlier', 100)] }, 1500, none)
  assert.deepEqual(
    strip.running.map((row) => row.id),
    running.slice(0, HOME_RUNNING).map((row) => row.id),
  )
  assert.equal(strip.more, running.length - HOME_RUNNING)
  assert.equal(strip.finished, 1)
})

test("Ramu's own chat is on screen already, so it is never listed as running work", () => {
  const strip = homeStrip({ running: [chat('ramu'), chat('task')], completed: [] }, 0, (row) => row.id === 'ramu')
  assert.deepEqual(
    strip.running.map((row) => row.id),
    ['task'],
  )
  assert.equal(
    homeStrip({ running: [chat('ramu')], completed: [] }, 0, (row) => row.id === 'ramu'),
    null,
  )
})

test('Open Ramu on starts on Ramu’s chat unless Where you left off was chosen', () => {
  assert.equal(OPEN_ON_KEY, 'open-on')
  assert.equal(openOnOf(undefined), 'ramu')
  assert.equal(openOnOf(''), 'ramu')
  assert.equal(openOnOf('last'), 'last')
})

test('only tabs and threads are kept as the place to come back to', () => {
  for (const path of ['/', '/work', '/needs-you', '/settings', '/chat/mac%3Atask'])
    assert.equal(placeToKeep(path), path)
  for (const path of ['/welcome', '/pair', '/chat/mac%3Atask/changes', '/settings/appearance', '/new'])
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
    needsYou: 2,
    running: [chat('ramu'), chat('task')],
    completed: [chat('done', 2000), chat('earlier', 100)],
  }
  assert.deepEqual(
    homeTodayCounts(model, 1500, (row) => row.id === 'ramu'),
    { needsYou: 2, running: 1, finished: 1 },
  )
  assert.deepEqual(homeTodayCounts({ needsYou: 0, running: [], completed: [] }, 0, none), {
    needsYou: 0,
    running: 0,
    finished: 0,
  })
})
