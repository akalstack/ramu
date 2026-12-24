import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { issueLists } = appModule('runtime/issueLists.ts')

const memory = () => {
  const items = new Map()
  return { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => void items.set(key, value) }
}
const list = (title, available = true) => ({
  available,
  trackers: available ? [{ id: 'gh', kind: 'github', name: 'GitHub' }] : [],
  projects: [],
  issues: title ? [{ id: title, title }] : [],
  total: title ? 1 : 0,
  errors: [],
})
const clock = () => {
  let at = 0
  return { now: () => at, pass: (ms) => void (at += ms) }
}

test('issues read once open on the kept list after a restart, and Issues shows before any read', async () => {
  const store = memory()
  await issueLists(store).read(['a'], 'open', async () => list('Login fails'))
  // A fresh start of the app, as after a restart: nothing read yet.
  const later = issueLists(store)
  assert.equal(later.get('a', 'open').issues[0].title, 'Login fails')
  assert.equal(later.available(['a']), true)
  assert.equal(later.get('b', 'open'), undefined, "one host's issues never show under another")
  assert.equal(later.get('a', 'closed'), undefined, 'closed is kept apart from open')
})

test('a reload keeps the list and Issues showing until the answer replaces it', async () => {
  const time = clock()
  const lists = issueLists(memory(), time.now)
  await lists.read(['a'], 'open', async () => list('First'))
  let answer
  const reading = lists.read(['a'], 'open', () => new Promise((resolve) => (answer = resolve)), true)
  assert.equal(lists.get('a', 'open').issues[0].title, 'First')
  assert.equal(lists.available(['a']), true)
  answer(list('Second'))
  await reading
  assert.equal(lists.get('a', 'open').issues[0].title, 'Second')
})

test('a host flapping offline and back keeps its last list; a failed read does not drop it', async () => {
  const time = clock()
  const lists = issueLists(memory(), time.now)
  await lists.read(['a'], 'open', async () => list('Kept'))
  time.pass(60_000)
  await lists.read(['a'], 'open', async () => {
    throw new Error('offline')
  })
  assert.equal(lists.get('a', 'open').issues[0].title, 'Kept')
  assert.equal(lists.available(['a']), true)
  time.pass(60_000)
  await lists.read(['a'], 'open', async () => list('Back'))
  assert.equal(lists.get('a', 'open').issues[0].title, 'Back')
})

test('Issues hides only once a finished read says no tracker is connected', async () => {
  const lists = issueLists(memory())
  assert.equal(lists.available(['a']), false)
  await lists.read(['a'], 'open', async () => list('One'))
  assert.equal(lists.available(['a']), true)
  await lists.read(['a'], 'open', async () => list('', false), true)
  assert.equal(lists.available(['a']), false)
})

test('the chip and the list share one read, and a fresh read is not asked again on mount', async () => {
  const time = clock()
  const lists = issueLists(memory(), time.now)
  let asked = 0
  const ask = async () => {
    asked++
    return list('One')
  }
  await Promise.all([lists.read(['a'], 'open', ask), lists.read(['a'], 'open', ask)])
  await lists.read(['a'], 'open', ask)
  assert.equal(asked, 1)
  assert.equal(lists.settled('a', 'open'), true)
  await lists.read(['a'], 'open', ask, true)
  assert.equal(asked, 2, 'Refresh always asks')
})

test('a list shows as it arrives, and one that stops part way keeps what came without still saying it is read', async () => {
  const lists = issueLists(memory())
  await lists.read(['a'], 'open', async () => list('Before'))
  let fail
  const reading = lists.read(
    ['a'],
    'open',
    (_host, _force, { kept, show }) => {
      assert.equal(kept.issues[0].title, 'Before')
      show({ ...list('Arrived'), reading: [{ id: 'jira', kind: 'jira', name: 'Jira' }] })
      return new Promise((_resolve, reject) => (fail = reject))
    },
    true,
  )
  assert.equal(lists.get('a', 'open').issues[0].title, 'Arrived')
  assert.equal(lists.get('a', 'open').reading.length, 1)
  fail(new Error('offline'))
  await reading
  assert.equal(lists.get('a', 'open').issues[0].title, 'Arrived')
  assert.equal(lists.get('a', 'open').reading, undefined)
})
