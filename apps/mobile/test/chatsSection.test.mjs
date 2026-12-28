import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { chatsRows, splitDone } = appModule('runtime/threadGroups')
const { chatBoard } = appModule('runtime/chatBoards')

// As the phone holds a thread: `id` names the host too, while the host's links (`reportsTo`, `startedFrom`) do not.
const thread = (id, host, extra = {}) => ({
  id: `${host}:${id}`,
  taskId: id,
  computerId: host,
  projectId: 'p',
  status: 'idle',
  lastActiveAt: 0,
  ...extra,
})
const inApp = (id, host, extra) =>
  thread(id, host, { projectId: 'no-project', channel: { id: 'ramu-chat', name: 'Ramu', inApp: true }, ...extra })
const telegram = (id, host, extra) =>
  thread(id, host, { projectId: 'no-project', channel: { id: 'tg', name: 'Telegram' }, ...extra })

const rowsFor = (threads, { all = threads, ...options } = {}) =>
  chatsRows(threads, {
    hostOf: (entry) => entry.computerId,
    hosts: ['a'],
    inAppOn: () => true,
    preferred: 'a',
    folded: false,
    appFolded: () => false,
    threadsOf: (chat) => chatBoard(all, chat.id).threads,
    quiet: false,
    needOf: (entry) => entry.need ?? 'idle',
    ...options,
  })
const shape = (rows) =>
  rows.map((row) =>
    row.kind === 'chats-group'
      ? `group:${row.group.name}:${row.count}${row.folded ? ':folded' : ''}`
      : row.kind === 'conversation'
        ? row.chat.taskId
        : row.kind === 'chats-fold'
          ? `  [${row.fold.more.open ? 'less' : `${row.fold.more.count} more`}]`
          : row.kind === 'own-group'
            ? `own:${row.group.name}:${row.count}${row.folded ? `:folded:${row.attention}` : ''}`
            : row.kind,
  )

test('Chats lead with the chats in the app, then chat apps, and keep busy conversations out of the threads below', () => {
  const { rows, rest } = rowsFor([
    thread('work', 'a'),
    telegram('tg-busy', 'a', { status: 'running', need: 'running' }),
    inApp('chat', 'a', { pinnedAt: 5 }),
  ])
  assert.deepEqual(shape(rows), ['chats-head', 'chat', 'group:Telegram:1', 'tg-busy'])
  assert.deepEqual(
    rest.map((entry) => entry.taskId),
    ['work'],
  )
})

test('a fresh host with chats on offers Start a chat, but not while a filter narrows the list', () => {
  assert.deepEqual(shape(rowsFor([thread('work', 'a')]).rows), ['chats-head', 'chats-start'])
  assert.deepEqual(rowsFor([thread('work', 'a')], { quiet: true }).rows, [])
  assert.equal(rowsFor([], {}).rows.find((row) => row.kind === 'chats-start')?.host, 'a')
})

test('with chats off there is no heading: nothing without chat apps, their conversations first with them', () => {
  const off = { inAppOn: () => false }
  assert.deepEqual(rowsFor([thread('work', 'a')], off).rows, [])
  const { rows, rest } = rowsFor([thread('work', 'a'), inApp('old-chat', 'a'), telegram('tg', 'a')], off)
  assert.deepEqual(shape(rows), ['group:Telegram:1', 'tg'])
  assert.deepEqual(
    rest.map((entry) => entry.taskId),
    ['work'],
  )
})

test('a host too old to say has no heading and no Start a chat', () => {
  const unknown = { inAppOn: () => undefined }
  assert.deepEqual(rowsFor([thread('work', 'a')], unknown).rows, [])
  assert.deepEqual(shape(rowsFor([telegram('tg', 'a')], unknown).rows), ['group:Telegram:1', 'tg'])
})

test('the heading starts chats on the host on screen when it keeps them, else on another that does', () => {
  const hosts = ['a', 'b']
  const on = (host) => host === 'b'
  assert.equal(rowsFor([], { hosts, inAppOn: on }).rows[0].host, 'b')
  assert.equal(rowsFor([], { hosts, inAppOn: () => true, preferred: 'b' }).rows[0].host, 'b')
  // Every host's chats in the app are one list by recency, with no heading between hosts.
  const { rows } = rowsFor([inApp('x', 'a', { lastActiveAt: 1 }), inApp('y', 'b', { lastActiveAt: 2 })], {
    hosts,
    inAppOn: () => true,
  })
  assert.deepEqual(shape(rows), ['chats-head', 'y', 'x'])
})

test('folded, the heading alone stays, amber while a conversation needs the person, else working while one runs', () => {
  const folded = { folded: true }
  const needs = rowsFor([inApp('chat', 'a', { need: 'running' }), telegram('tg', 'a', { need: 'needs-you' })], folded)
  assert.deepEqual(shape(needs.rows), ['chats-head'])
  assert.equal(needs.rows[0].attention, 'needs-you')
  assert.equal(rowsFor([inApp('chat', 'a', { need: 'running' })], folded).rows[0].attention, 'running')
  assert.equal(rowsFor([inApp('chat', 'a')], folded).rows[0].attention, null)
  // Open, the heading carries no mark: the rows below show each status.
  assert.equal(rowsFor([inApp('chat', 'a', { need: 'needs-you' })]).rows[0].attention, null)
})

test('a chat with threads is one row, and its threads are in neither list', () => {
  const { rows, rest } = rowsFor([
    thread('helper', 'a', { reportsTo: 'chat', status: 'needs-input' }),
    inApp('chat', 'a'),
    thread('work', 'a'),
    telegram('tg', 'a'),
    thread('tg-helper', 'a', { reportsTo: 'tg' }),
    thread('done', 'a', { startedFrom: { groupId: 'g', taskId: 'chat', title: null }, doneAt: 1 }),
  ])
  assert.deepEqual(shape(rows), ['chats-head', 'chat', 'group:Telegram:1', 'tg'])
  assert.deepEqual(
    rest.map((entry) => entry.taskId),
    ['work'],
  )
})

test('a filter lists every matching thread flat, a chat’s own too, whether or not its chat matches', () => {
  const all = [
    inApp('chat', 'a'),
    inApp('busy', 'a', { status: 'running' }),
    thread('helper', 'a', { reportsTo: 'chat', status: 'running' }),
    thread('second', 'a', { reportsTo: 'busy', status: 'running' }),
    thread('own', 'a', { status: 'running' }),
  ]
  const { rows, rest } = rowsFor(
    all.filter((entry) => entry.status === 'running'),
    { all, quiet: true },
  )
  assert.deepEqual(shape(rows), ['chats-head', 'busy'])
  assert.deepEqual(
    rest.map((entry) => entry.taskId),
    ['helper', 'second', 'own'],
  )
})

test('a thread on a linked host is its chat’s, and lists below only where its chat is not shown', () => {
  const from = { kind: 'thread', taskId: 'plan', sessionId: 's', title: '', host: 'A' }
  const there = thread('there', 'b', { startedFrom: from, status: 'needs-input', need: 'needs-you' })
  const plan = inApp('plan', 'a', { startedElsewhere: ['there'] })
  const all = [there, plan]
  assert.deepEqual(rowsFor(all, { hosts: ['a', 'b'] }).rest, [])
  // One host picked: its chat still counts the thread on the other one.
  assert.equal(rowsFor([plan], { all, folded: true }).rows[0].attention, 'needs-you')
  assert.deepEqual(rowsFor([there], { all, hosts: ['b'], preferred: 'b' }).rest, [there])
})

test('a thread reporting to another thread, or to a chat on another host, stays below', () => {
  const { rows, rest } = rowsFor(
    [
      inApp('chat', 'a'),
      thread('parent', 'a'),
      thread('sub', 'a', { reportsTo: 'parent' }),
      thread('far', 'b', { reportsTo: 'chat' }),
    ],
    { hosts: ['a', 'b'] },
  )
  assert.deepEqual(shape(rows), ['chats-head', 'chat'])
  assert.deepEqual(
    rest.map((entry) => entry.taskId),
    ['parent', 'sub', 'far'],
  )
})

test('folded, a thread under a chat that needs the person marks the heading too', () => {
  const { rows } = rowsFor([inApp('chat', 'a'), thread('helper', 'a', { reportsTo: 'chat', need: 'needs-you' })], {
    folded: true,
  })
  assert.equal(rows[0].attention, 'needs-you')
})

test('with chats turned off, the threads that reported to a hidden chat list below again, in their place', () => {
  const { rows, rest } = rowsFor(
    [thread('first', 'a'), thread('helper', 'a', { reportsTo: 'chat' }), inApp('chat', 'a'), thread('last', 'a')],
    { inAppOn: () => false },
  )
  assert.deepEqual(rows, [])
  assert.deepEqual(
    rest.map((entry) => entry.taskId),
    ['first', 'helper', 'last'],
  )
})

test('each linked chat app is a counted group under the chats in the app, the most recent first inside', () => {
  const slack = (id, host, extra) =>
    thread(id, host, { projectId: 'no-project', channel: { id: 'sl', name: 'Slack' }, ...extra })
  const { rows } = rowsFor([
    telegram('tg-old', 'a', { lastActiveAt: 1 }),
    inApp('chat-old', 'a', { lastActiveAt: 2 }),
    slack('sl', 'a', { lastActiveAt: 3 }),
    telegram('tg-new', 'a', { lastActiveAt: 9 }),
    inApp('chat-new', 'a', { lastActiveAt: 8 }),
  ])
  assert.deepEqual(shape(rows), [
    'chats-head',
    'chat-new',
    'chat-old',
    'group:Telegram:2',
    'tg-new',
    'tg-old',
    'group:Slack:1',
    'sl',
  ])
  // The first row of each list draws no hairline above it.
  assert.deepEqual(
    rows.filter((row) => row.kind === 'conversation' && row.first).map((row) => row.chat.taskId),
    ['chat-new', 'tg-new', 'sl'],
  )
  assert.ok(rows.every((row) => row.kind !== 'chats-group' || !row.namesHost))
  // Start a chat sits where the chats in the app list, above the groups.
  assert.deepEqual(shape(rowsFor([telegram('tg', 'a')]).rows), ['chats-head', 'chats-start', 'group:Telegram:1', 'tg'])
})

test('two hosts linking the same app each name their host; one app on one host does not', () => {
  const { rows } = rowsFor([telegram('a-tg', 'a'), telegram('b-tg', 'b')], { hosts: ['a', 'b'] })
  assert.deepEqual(
    rows.filter((row) => row.kind === 'chats-group').map((row) => [row.group.key, row.namesHost]),
    [
      ['a:tg', true],
      ['b:tg', true],
    ],
  )
})

test('a folded group keeps its heading alone, marked while a chat inside needs the person or works', () => {
  const folded = { appFolded: (key) => key === 'a:tg' }
  const threads = [inApp('chat', 'a'), telegram('tg', 'a', { need: 'needs-you' }), telegram('tg-2', 'a')]
  const { rows } = rowsFor(threads, folded)
  assert.deepEqual(shape(rows), ['chats-head', 'chat', 'group:Telegram:2:folded'])
  assert.equal(rows[2].attention, 'needs-you')
  assert.equal(rowsFor([telegram('tg', 'a', { need: 'running' })], folded).rows.at(-1).attention, 'running')
  assert.equal(rowsFor([telegram('tg', 'a')], folded).rows.at(-1).attention, null)
  // Open, the rows say it themselves.
  assert.equal(rowsFor(threads).rows[2].attention, null)
  // A filter shows a folded group's matches.
  assert.deepEqual(shape(rowsFor(threads, { ...folded, quiet: true }).rows), [
    'chats-head',
    'chat',
    'group:Telegram:2',
    'tg',
    'tg-2',
  ])
})

test('a group the person closed stays closed whatever its threads do', () => {
  const read = (tg) => shape(rowsFor([inApp('chat', 'a'), telegram('tg', 'a', tg)], { appFolded: () => true }).rows)
  const before = read({})
  assert.deepEqual(read({ need: 'needs-you' }), before)
  assert.deepEqual(read({ need: 'needs-you', lastActiveAt: 9 }), before)
})

test('a pinned chat leads the chats, and the person’s own order holds when they sort by hand', () => {
  const chats = [
    inApp('recent', 'a', { lastActiveAt: 9, position: 0 }),
    inApp('pinned', 'a', { lastActiveAt: 1, pinnedAt: 5, position: 2 }),
    inApp('older', 'a', { lastActiveAt: 3, position: 1 }),
  ]
  const order = (options) => shape(rowsFor(chats, options).rows).slice(1)
  assert.deepEqual(order({}), ['pinned', 'recent', 'older'])
  const swapped = [chats[0], chats[1], { ...chats[2], position: -1 }]
  assert.deepEqual(shape(rowsFor(swapped, { sort: 'manual' }).rows).slice(1), ['pinned', 'older', 'recent'])
})

test('outside the chats too, only a thread marked done moves to Done, whichever host it is on', () => {
  const merged = { state: 'delivered', delivered: { via: 'merged' } }
  const { open, done } = splitDone([
    thread('idle', 'a', { executionState: 'idle', lastActiveAt: 1 }),
    thread('linked', 'b', { executionState: 'idle', lifecycle: merged }),
    thread('linked-done', 'b', { doneAt: 7 }),
    thread('marked', 'a', { doneAt: 9 }),
  ])
  assert.deepEqual(
    open.map((entry) => entry.taskId),
    ['idle', 'linked'],
  )
  assert.deepEqual(
    done.map((entry) => entry.taskId),
    ['marked', 'linked-done'],
  )
})

test('a chat whose thread works is not held back with the idle ones', () => {
  const idle = Array.from({ length: 12 }, (_, n) =>
    inApp(`c${n}`, 'a', { executionState: 'idle', lastActiveAt: 100 - n }),
  )
  const rows = shape(rowsFor([...idle, thread('helper', 'a', { reportsTo: 'c11', status: 'running' })]).rows)
  assert.equal(rows[1], 'c11')
})

test('older idle chats wait behind one Show more row while busy ones always show', () => {
  const idle = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) =>
    inApp(`c${n}`, 'a', { executionState: 'idle', lastActiveAt: 100 - n }),
  )
  const threads = [...idle, inApp('busy', 'a', { status: 'running', need: 'running', lastActiveAt: 0 })]
  const closed = shape(rowsFor(threads).rows)
  assert.equal(closed.includes('busy'), true)
  assert.equal(closed.includes('c9'), false)
  assert.equal(closed.at(-1), '  [2 more]')
  const open = shape(rowsFor(threads, { moreChats: (key) => key === 'own' }).rows)
  assert.equal(open.includes('c10'), true)
  assert.equal(open.includes('  [less]'), true)
  assert.equal(shape(rowsFor(threads, { quiet: true }).rows).includes('c10'), true)
})

test('the person’s groups list after the projects in none, over every host, and fold with what waits inside', () => {
  const work = { id: 'g', name: 'Work', place: 0, at: 1 }
  const chats = [
    inApp('one', 'a', { group: work, lastActiveAt: 3, need: 'running' }),
    inApp('two', 'b', { group: work, lastActiveAt: 2 }),
    inApp('free', 'a', { group: null, lastActiveAt: 1 }),
    telegram('tg', 'a'),
  ]
  const on = { hosts: ['a', 'b'] }
  assert.deepEqual(shape(rowsFor(chats, on).rows), [
    'chats-head',
    'free',
    'own:Work:2',
    'one',
    'two',
    'group:Telegram:1',
    'tg',
  ])
  const folded = { ...on, groupFolded: (id) => id === 'g' }
  assert.deepEqual(shape(rowsFor(chats, folded).rows), [
    'chats-head',
    'free',
    'own:Work:2:folded:running',
    'group:Telegram:1',
    'tg',
  ])
  // A filter looks inside a folded group.
  assert.deepEqual(shape(rowsFor([chats[0]], { ...folded, quiet: true }).rows), ['chats-head', 'own:Work:1', 'one'])
})
