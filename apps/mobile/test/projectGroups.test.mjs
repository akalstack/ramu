import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const {
  applyTidyUp,
  askTidyUp,
  groupBeside,
  groupsOf,
  moveToGroup,
  moveToNewGroup,
  removeGroup,
  renameGroup,
  swapGroups,
} = appModule('runtime/projectGroups')
const { currentToast } = appModule('runtime/toast')
const { arrangeSections } = appModule('runtime/threadGroups')

const work = { id: 'g1', name: 'Work', place: 0, at: 1 }
const home = { id: 'g2', name: 'Home', place: 1, at: 1 }
const project = (id, host, group, extra = {}) => ({
  id: `${host}:${id}`,
  taskId: id,
  computerId: host,
  title: id,
  projectId: 'no-project',
  channel: { id: 'ramu-chat', name: 'Ramu', inApp: true },
  lastActiveAt: 1,
  createdAt: 1,
  pinnedAt: null,
  position: null,
  doneAt: null,
  ...(group === undefined ? {} : { group }),
  ...extra,
})

const fakeStore = (chats, { offline = [], refuse } = {}) => {
  const calls = []
  const store = {
    chats,
    language: 'en',
    isOnline: (host) => !offline.includes(host),
    invoke: async (...args) => {
      calls.push(args)
      if (refuse) throw new Error(refuse)
    },
    changeChat: async (id, patch, call) => {
      const before = store.chats
      store.chats = store.chats.map((chat) => (chat.id === id ? { ...chat, ...patch } : chat))
      try {
        await call()
      } catch (error) {
        store.chats = before
        throw error
      }
    },
  }
  const read = () =>
    groupsOf(store.chats).map(({ group, projects }) => [group.name, projects.map((each) => each.taskId)])
  return { get: () => store, calls, read, of: (id) => store.chats.find((chat) => chat.taskId === id) }
}
const settled = () => new Promise((resolve) => setImmediate(resolve))

test('a project goes into a group, a new one, and out again on its own host', () => {
  const { get, calls, read, of } = fakeStore([project('one', 'a', work), project('two', 'b', null)])
  moveToGroup(get, of('two'), 'g1')
  assert.deepEqual(calls, [['b', 'tasks.group', [['two', work]]]])
  assert.deepEqual(read(), [['Work', ['one', 'two']]])
  moveToNewGroup(get, of('two'), 'Trips')
  assert.deepEqual(read(), [
    ['Work', ['one']],
    ['Trips', ['two']],
  ])
  moveToGroup(get, of('two'), null)
  assert.deepEqual(read(), [['Work', ['one']]])
})

test('a group is renamed, moved and undone on every host it is on', async () => {
  const { get, calls, read } = fakeStore([
    project('one', 'a', work),
    project('two', 'b', work),
    project('x', 'a', home),
  ])
  renameGroup(get, 'g1', 'Office')
  assert.deepEqual(
    calls.map((call) => call[0]),
    ['a', 'b'],
  )
  assert.equal(groupBeside(groupsOf(get().chats), 'g1', -1), undefined)
  swapGroups(get, 'g1', groupBeside(groupsOf(get().chats), 'g1', 1))
  assert.deepEqual(read(), [
    ['Home', ['x']],
    ['Office', ['one', 'two']],
  ])
  removeGroup(get, 'g1')
  assert.deepEqual(read(), [['Home', ['x']]])
  await settled()
  currentToast().action.run()
  assert.deepEqual(read(), [
    ['Home', ['x']],
    ['Office', ['one', 'two']],
  ])
})

test('a host that is away, too old or refuses keeps what it had, and the phone says so', async () => {
  const away = fakeStore([project('one', 'a', work), project('two', 'b', null)], { offline: ['b'] })
  moveToGroup(away.get, away.of('two'), 'g1')
  assert.deepEqual(away.calls, [])
  assert.match(currentToast().message, /offline/)
  const old = fakeStore([project('one', 'a', work), project('two', 'b')])
  moveToGroup(old.get, old.of('two'), 'g1')
  assert.deepEqual(old.calls, [])
  assert.match(currentToast().message, /Update Ramu/)
  const refused = fakeStore([project('one', 'a', work), project('two', 'b', null)], { refuse: 'No access' })
  moveToGroup(refused.get, refused.of('two'), 'g1')
  await settled()
  assert.equal(currentToast().message, 'No access')
  assert.deepEqual(refused.read(), [['Work', ['one']]])
})

test('Arrange has a list for each group', () => {
  const chats = [
    project('one', 'a', work, { position: 1 }),
    project('two', 'a', work, { position: 0 }),
    project('free', 'a', null),
  ]
  const sections = arrangeSections(chats, {
    hostOf: (chat) => chat.computerId,
    hosts: ['a'],
    inAppOn: () => true,
    preferred: 'a',
    threadsOf: () => [],
  })
  assert.deepEqual(
    sections.map((section) => [section.title, section.items.map((item) => item.taskId)]),
    [
      ['Projects', ['free']],
      ['Work', ['two', 'one']],
    ],
  )
})

test('Tidy up asks each host once, leaves out those that cannot group, and one Undo puts all back', async () => {
  const { get, calls, read, of } = fakeStore(
    [
      project('one', 'a', null),
      project('two', 'a', null),
      project('gone', 'a', null, { status: 'archived' }),
      project('old', 'b'),
      project('away', 'c', null),
    ],
    { offline: ['c'] },
  )
  const invoke = get().invoke
  get().invoke = async (...args) => {
    await invoke(...args)
    return args[1] === 'projects.suggestGroups'
      ? { groups: [{ name: 'Trips', projects: ['one', 'two'] }], archive: ['two'] }
      : undefined
  }
  const answer = await askTidyUp(get)
  assert.deepEqual(calls, [['a', 'projects.suggestGroups']])
  assert.deepEqual(
    answer.projects.map((each) => each.taskId),
    ['one', 'two', 'old', 'away'],
  )
  assert.deepEqual(
    answer.suggested[0].groups[0].projects.map((each) => each.id),
    ['a:one', 'a:two'],
  )
  assert.deepEqual(answer.notes, [
    { host: 'b', text: 'Update Ramu on that computer to group its projects.' },
    { host: 'c', text: 'This host is offline, so its projects stay as they are.' },
  ])
  assert.deepEqual(read(), [])
  const trips = { id: 'g3', name: 'Trips', place: 0, at: 1 }
  applyTidyUp(get, [{ project: of('one'), group: trips }], [of('two')], async () => ({
    pauses: false,
    archive: (thread) => get().invoke(thread.computerId, 'tasks.archive', thread.taskId, true),
    undo: (thread) => get().invoke(thread.computerId, 'tasks.archive', thread.taskId, false),
  }))
  assert.deepEqual(read(), [['Trips', ['one']]])
  await settled()
  assert.equal(of('two').status, 'archived')
  currentToast().action.run()
  await settled()
  assert.deepEqual(read(), [])
  assert.equal(of('two').status, 'idle')
})

test('a host whose model fails says why and gives no groups', async () => {
  const { get } = fakeStore([project('one', 'a', null)], { refuse: 'Usage limit reached' })
  const answer = await askTidyUp(get)
  assert.deepEqual(answer.suggested, [])
  assert.deepEqual(answer.notes, [{ host: 'a', text: 'Usage limit reached' }])
})
