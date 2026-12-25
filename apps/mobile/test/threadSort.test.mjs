import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { saveThreadOrder, startManualOrder, threadSortOf, THREAD_SORT_KEY } = appModule('runtime/threadSort')
const { arrangeSections } = appModule('runtime/threadGroups')
const { currentToast } = appModule('runtime/toast')

const thread = (id, extra = {}) => ({
  id: `a:${id}`,
  taskId: id,
  computerId: 'a',
  title: id,
  lastActiveAt: 1,
  createdAt: 1,
  pinnedAt: null,
  position: null,
  doneAt: null,
  ...extra,
})

const fakeStore = ({ refuse, offline = [] } = {}) => {
  const calls = []
  const places = new Map()
  const store = {
    language: 'en',
    isOnline: (host) => !offline.includes(host),
    invoke: async (...args) => {
      calls.push(args)
      if (refuse) throw new Error(refuse)
    },
    changeChat: async (id, patch, call) => {
      places.set(id, patch.position)
      await call()
    },
  }
  return { store: () => store, calls, places }
}

const settled = () => new Promise((resolve) => setImmediate(resolve))

test('the sort is automatic until this phone picks its own order', () => {
  assert.equal(threadSortOf(undefined), 'auto')
  assert.equal(threadSortOf({ [THREAD_SORT_KEY]: 'manual' }), 'manual')
})

test('a dragged order tells each reachable host its own threads’ places in one call', async () => {
  const { store, calls, places } = fakeStore({ offline: ['c'] })
  saveThreadOrder(store, [
    thread('x'),
    thread('y', { id: 'b:y', computerId: 'b' }),
    thread('z'),
    thread('w', { id: 'c:w', computerId: 'c' }),
  ])
  await settled()
  assert.deepEqual(
    calls.map(([host, method]) => [host, method]),
    [
      ['a', 'tasks.reorder'],
      ['b', 'tasks.reorder'],
    ],
  )
  assert.deepEqual([...places.keys()].sort(), ['a:x', 'a:z', 'b:y'])
})

test('a host too old to keep an order says to update it', async () => {
  const { store } = fakeStore({ refuse: 'Unknown method: tasks.reorder' })
  saveThreadOrder(store, [thread('x')])
  await settled()
  assert.equal(currentToast()?.message, 'Update Ramu on that computer to sort by dragging.')
})

test('the first switch to manual keeps the order as it stood, and later ones leave the saved order alone', async () => {
  const first = fakeStore()
  startManualOrder(
    first.store,
    [thread('old', { lastActiveAt: 1 }), thread('new', { lastActiveAt: 9 })],
    ['a'],
    () => true,
    'a',
  )
  await settled()
  assert.ok(first.places.get('a:new') < first.places.get('a:old'))
  const later = fakeStore()
  startManualOrder(later.store, [thread('old', { position: 3 })], ['a'], () => true, 'a')
  await settled()
  assert.equal(later.calls.length, 0)
})

test('arranging lists what the person can drag, group by group, pinned threads apart', () => {
  // A chat's own threads keep the order of its Threads list, so they are not here to drag.
  const helper = thread('helper', { reportsTo: 'chat' })
  const sections = arrangeSections(
    [
      helper,
      thread('chat', { projectId: 'no-project', channel: { id: 'ramu-chat', name: 'Ramu', inApp: true } }),
      thread('one', { position: 1 }),
      thread('two', { position: 0 }),
      thread('kept', { pinnedAt: 3 }),
      thread('finished', { doneAt: 5 }),
    ],
    {
      hostOf: (chat) => chat.computerId,
      hosts: ['a'],
      inAppOn: () => true,
      preferred: 'a',
      threadsOf: () => [helper],
    },
  )
  assert.deepEqual(
    sections.map((section) => [section.key, section.items.map((item) => item.taskId)]),
    [
      ['chats', ['chat']],
      ['pinned', ['kept']],
      ['threads', ['two', 'one']],
    ],
  )
})
