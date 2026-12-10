import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { chatsRows } = appModule('runtime/threadGroups')

const thread = (id, host, extra = {}) => ({ id, computerId: host, projectId: 'p', status: 'idle', ...extra })
const inApp = (id, host, extra) =>
  thread(id, host, { projectId: 'no-project', channel: { id: 'ramu-chat', name: 'Ramu', inApp: true }, ...extra })
const telegram = (id, host, extra) =>
  thread(id, host, { projectId: 'no-project', channel: { id: 'tg', name: 'Telegram' }, ...extra })

const rowsFor = (threads, options = {}) =>
  chatsRows(threads, {
    hostOf: (entry) => entry.computerId,
    hosts: ['a'],
    inAppOn: () => true,
    preferred: 'a',
    folded: false,
    quiet: false,
    needOf: (entry) => entry.need ?? 'idle',
    ...options,
  })
const shape = (rows) =>
  rows.map((row) =>
    row.kind === 'chats-group'
      ? `group:${row.group.kind}`
      : row.kind === 'conversation'
        ? `${'  '.repeat(row.depth)}${row.chat.id}`
        : row.kind,
  )

test('Chats lead with the chats in the app, then chat apps, and keep busy conversations out of the threads below', () => {
  const { rows, rest } = rowsFor([
    thread('work', 'a'),
    telegram('tg-busy', 'a', { status: 'running', need: 'running' }),
    inApp('chat', 'a', { pinnedAt: 5 }),
  ])
  assert.deepEqual(shape(rows), ['chats-head', 'group:in-app', 'chat', 'group:chat-app', 'tg-busy'])
  assert.deepEqual(
    rest.map((entry) => entry.id),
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
  assert.deepEqual(shape(rows), ['group:chat-app', 'tg'])
  assert.deepEqual(
    rest.map((entry) => entry.id),
    ['work'],
  )
})

test('a host too old to say has no heading and no Start a chat', () => {
  const unknown = { inAppOn: () => undefined }
  assert.deepEqual(rowsFor([thread('work', 'a')], unknown).rows, [])
  assert.deepEqual(shape(rowsFor([telegram('tg', 'a')], unknown).rows), ['group:chat-app', 'tg'])
})

test('the heading starts chats on the host on screen when it keeps them, else on another that does', () => {
  const hosts = ['a', 'b']
  const on = (host) => host === 'b'
  assert.equal(rowsFor([], { hosts, inAppOn: on }).rows[0].host, 'b')
  assert.equal(rowsFor([], { hosts, inAppOn: () => true, preferred: 'b' }).rows[0].host, 'b')
  // Each host's chats in the app are their own group, so several hosts each say where theirs are.
  const { rows } = rowsFor([inApp('x', 'a'), inApp('y', 'b')], { hosts, inAppOn: () => true })
  assert.deepEqual(
    rows.filter((row) => row.kind === 'chats-group').map((row) => row.group.host),
    ['a', 'b'],
  )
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

test('a thread reporting to a chat sits right under it, indented, and not again below', () => {
  const { rows, rest } = rowsFor([
    thread('helper', 'a', { reportsTo: 'chat' }),
    inApp('chat', 'a'),
    thread('work', 'a'),
    telegram('tg', 'a'),
    thread('tg-helper', 'a', { reportsTo: 'tg' }),
  ])
  assert.deepEqual(shape(rows), [
    'chats-head',
    'group:in-app',
    'chat',
    '  helper',
    'group:chat-app',
    'tg',
    '  tg-helper',
  ])
  assert.deepEqual(
    rest.map((entry) => entry.id),
    ['work'],
  )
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
  assert.deepEqual(shape(rows), ['chats-head', 'group:in-app', 'chat'])
  assert.deepEqual(
    rest.map((entry) => entry.id),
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
    rest.map((entry) => entry.id),
    ['first', 'helper', 'last'],
  )
})
