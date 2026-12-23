import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule, sharedModule } from './tsModule.mjs'

const { chatsRows, splitDone } = appModule('runtime/threadGroups')
const { chatAppsToOpen } = sharedModule('chat/conversations')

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

const rowsFor = (threads, options = {}) =>
  chatsRows(threads, {
    hostOf: (entry) => entry.computerId,
    hosts: ['a'],
    inAppOn: () => true,
    preferred: 'a',
    folded: false,
    appFolded: () => false,
    threadsFolded: () => false,
    doneOpen: () => false,
    allOpen: () => false,
    quiet: false,
    needOf: (entry) => entry.need ?? 'idle',
    ...options,
  })
const halves = ({ more, done }) =>
  [more && (more.open ? 'less' : `${more.count} more`), done && (done.open ? 'hide done' : `${done.count} done`)]
    .filter(Boolean)
    .join(' · ')
const shape = (rows) =>
  rows.map((row) =>
    row.kind === 'chats-group'
      ? `group:${row.group.name}:${row.count}${row.folded ? ':folded' : ''}`
      : row.kind === 'conversation'
        ? `${'  '.repeat(row.depth)}${row.chat.taskId}${row.threads ? `:${row.threads.count}${row.threads.open ? '' : ':folded'}` : ''}`
        : row.kind === 'chat-fold' || row.kind === 'chats-fold'
          ? `  [${halves(row.fold)}]`
          : row.kind === 'chat-done-more'
            ? `  ${row.count} more done`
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

test('a thread reporting to a chat sits right under it, indented, and not again below', () => {
  const { rows, rest } = rowsFor([
    thread('helper', 'a', { reportsTo: 'chat' }),
    inApp('chat', 'a'),
    thread('work', 'a'),
    telegram('tg', 'a'),
    thread('tg-helper', 'a', { reportsTo: 'tg' }),
  ])
  assert.deepEqual(shape(rows), ['chats-head', 'chat:1', '  helper', 'group:Telegram:1', 'tg:1', '  tg-helper'])
  assert.deepEqual(
    rest.map((entry) => entry.taskId),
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
  const { rows, apps } = rowsFor(threads, folded)
  assert.deepEqual(shape(rows), ['chats-head', 'chat', 'group:Telegram:2:folded'])
  assert.equal(rows[2].attention, 'needs-you')
  assert.deepEqual(apps, [{ key: 'a:tg', folded: true, needing: ['a:tg'] }])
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

test('a folded group opens by itself when a chat inside starts needing the person, and only then', () => {
  const folded = { appFolded: () => true }
  const seen = new Map()
  const read = (threads, options = folded) => chatAppsToOpen(seen, rowsFor(threads, options).apps)
  // Folded with a chat already needing the person: it stays as the person left it.
  assert.deepEqual(read([telegram('tg', 'a', { need: 'needs-you' }), telegram('tg-2', 'a')]), [])
  assert.deepEqual(read([telegram('tg', 'a', { need: 'needs-you' }), telegram('tg-2', 'a', { need: 'running' })]), [])
  assert.deepEqual(read([telegram('tg', 'a', { need: 'needs-you' }), telegram('tg-2', 'a', { need: 'needs-you' })]), [
    'a:tg',
  ])
  // The whole section folded, the groups are still watched.
  assert.deepEqual(read([telegram('tg', 'a'), inApp('chat', 'a')], { ...folded, folded: true }), [])
  assert.deepEqual(
    read([telegram('tg', 'a'), thread('helper', 'a', { reportsTo: 'tg', need: 'needs-you' })], {
      ...folded,
      folded: true,
    }),
    ['a:tg'],
  )
  // An open group has nothing to open.
  assert.deepEqual(read([telegram('tg', 'a', { need: 'needs-you' })], { appFolded: () => false }), [])
})

test("a chat's threads list under it once all are opened, needs you first, nested under the thread that started them", () => {
  const helpers = Array.from({ length: 6 }, (_, index) =>
    thread(`run${index}`, 'a', { reportsTo: 'chat', status: 'running', lastActiveAt: index }),
  )
  const { rows, chats } = rowsFor(
    [
      inApp('chat', 'a'),
      ...helpers,
      thread('ask', 'a', { reportsTo: 'chat', status: 'needs-input', lastActiveAt: 1 }),
      thread('sub', 'a', {
        reportsTo: 'ask',
        status: 'running',
        startedFrom: { groupId: 'g', taskId: 'ask', title: null },
      }),
      thread('old', 'a', { reportsTo: 'chat', doneAt: 5 }),
    ],
    { allOpen: () => true },
  )
  assert.deepEqual(shape(rows).slice(0, 4), ['chats-head', 'chat:8', '  ask', '    sub'])
  assert.equal(rows.filter((row) => row.kind === 'conversation' && row.depth > 0).length, 9)
  assert.equal(shape(rows).at(-1), '  old')
  assert.deepEqual(chats, [{ key: 'pref-device:chat-threads-folded:a:chat', folded: false, needing: ['a:ask'] }])
})

test('a folded chat keeps its row alone with the count and needs-you mark; a filter shows its matches', () => {
  const threads = [
    inApp('chat', 'a'),
    thread('ask', 'a', { reportsTo: 'chat', status: 'needs-input' }),
    thread('old', 'a', { reportsTo: 'chat', doneAt: 5 }),
  ]
  const folded = rowsFor(threads, { threadsFolded: (host, id) => host === 'a' && id === 'chat' })
  assert.deepEqual(shape(folded.rows), ['chats-head', 'chat:1:folded'])
  assert.equal(folded.rows[1].threads.attention, true)
  assert.equal(folded.chats[0].folded, true)
  const filtered = rowsFor(threads, { threadsFolded: () => true, quiet: true })
  assert.deepEqual(shape(filtered.rows), ['chats-head', 'chat:1', '  ask', '  old'])
})

test('a single done thread under a chat shows directly, and multiple done threads wait behind one line', () => {
  const single = [inApp('chat', 'a'), thread('old', 'a', { reportsTo: 'chat', doneAt: 5 })]
  assert.deepEqual(shape(rowsFor(single).rows), ['chats-head', 'chat:1', '  old'])
  const several = [
    inApp('chat', 'a'),
    thread('older', 'a', { reportsTo: 'chat', doneAt: 5, lastActiveAt: 5 }),
    thread('newer', 'a', { reportsTo: 'chat', doneAt: 10, lastActiveAt: 10 }),
  ]
  assert.deepEqual(shape(rowsFor(several).rows), ['chats-head', 'chat:2', '  [2 done]'])
  assert.deepEqual(shape(rowsFor(several, { doneOpen: () => true }).rows), [
    'chats-head',
    'chat:2',
    '  [hide done]',
    '  newer',
    '  older',
  ])
})

test('A chat with many threads shows the first few, needs you first, and keeps the rest and its done ones behind one line', () => {
  const under = (id, extra) => thread(id, 'a', { reportsTo: 'chat', createdAt: 1, ...extra })
  const threads = [
    inApp('chat', 'a'),
    ...[1, 2, 3, 4, 5].map((index) => under(`w${index}`, { status: 'running', lastActiveAt: 10 - index })),
    under('ready', { executionState: 'idle', lastActiveAt: 1 }),
    under('ask', { status: 'needs-input', lastActiveAt: 0 }),
  ]
  assert.deepEqual(shape(rowsFor(threads).rows), [
    'chats-head',
    'chat:7',
    '  ask',
    '  w1',
    '  w2',
    '  w3',
    '  w4',
    '  [2 more]',
  ])
  assert.deepEqual(shape(rowsFor(threads, { allOpen: () => true }).rows).slice(2), [
    '  ask',
    '  w1',
    '  w2',
    '  w3',
    '  w4',
    '  w5',
    '  ready',
    '  [less]',
  ])
})

test('a chat’s line holds both halves, and a long done list opens a step at a time', () => {
  const threads = [
    inApp('chat', 'a'),
    ...Array.from({ length: 15 }, (_, index) => thread(`o${index}`, 'a', { reportsTo: 'chat' })),
    ...Array.from({ length: 32 }, (_, index) => thread(`d${index}`, 'a', { reportsTo: 'chat', doneAt: index + 1 })),
  ]
  const closed = shape(rowsFor(threads).rows)
  assert.equal(closed.length, 2 + 5 + 1)
  assert.equal(closed.at(-1), '  [10 more · 32 done]')
  const open = shape(rowsFor(threads, { doneOpen: () => true }).rows)
  assert.equal(open[7], '  [10 more · hide done]')
  assert.equal(open.at(-1), '  22 more done')
  assert.equal(shape(rowsFor(threads, { doneOpen: () => true, doneShown: () => 20 }).rows).at(-1), '  12 more done')
})

test('a thread a chat started on another host sits under it and says so', () => {
  const from = { kind: 'thread', taskId: 'plan', sessionId: 's', title: '', host: 'A' }
  const { rows, rest } = rowsFor(
    [
      thread('there', 'b', { startedFrom: from }),
      thread('here', 'a', { reportsTo: 'plan' }),
      inApp('plan', 'a', { startedElsewhere: ['there'] }),
    ],
    { hosts: ['a', 'b'], allOpen: () => true },
  )
  assert.deepEqual(
    rows.filter((row) => row.depth > 0).map((row) => [row.chat.taskId, row.otherHost]),
    [
      ['there', true],
      ['here', false],
    ],
  )
  assert.deepEqual(rest, [])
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

test('a read, idle thread under a chat stays open until it is marked done, on its own host and a linked one', () => {
  const under = (id, host, extra) => thread(id, host, { reportsTo: 'chat', createdAt: 1, ...extra })
  const merged = { state: 'delivered', delivered: { via: 'merged' } }
  const threads = [
    inApp('chat', 'a', { startedElsewhere: ['away', 'away-done'] }),
    under('idle', 'a', { executionState: 'idle', lifecycle: merged }),
    under('marked', 'a', { doneAt: 5 }),
    under('away', 'b', { executionState: 'idle', startedFrom: { host: 'a', taskId: 'chat', title: null } }),
    under('away-done', 'b', { doneAt: 6, startedFrom: { host: 'a', taskId: 'chat', title: null } }),
  ]
  const rows = shape(rowsFor(threads).rows)
  assert.equal(rows.includes('  idle'), true)
  assert.equal(rows.includes('  marked'), false)
  assert.equal(rows.includes('  [2 done]'), true)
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

test('threads a chat started stay in its group without a report link, counted once', () => {
  // A split-work part and a thread of a stopped chat carry the start link and no `reportsTo`.
  const started = { startedFrom: { groupId: 'g', taskId: 'plan', title: null } }
  const { rows, rest } = rowsFor(
    [
      inApp('plan', 'a'),
      thread('running', 'a', { ...started, status: 'running', need: 'running' }),
      thread('done', 'a', { ...started, doneAt: 1 }),
      thread('done-elsewhere-project', 'a', { ...started, doneAt: 2, projectId: 'q' }),
      thread('archived', 'a', { ...started, status: 'archived' }),
      thread('own', 'a'),
    ],
    { doneOpen: () => true },
  )
  assert.deepEqual(
    rest.map((entry) => entry.taskId),
    ['own'],
  )
  assert.equal(rows.find((row) => row.kind === 'chat-fold').fold.done.count, 2)
  assert.deepEqual(
    rows.filter((row) => row.kind === 'conversation' && row.depth > 0).map((row) => row.chat.taskId),
    ['running', 'done', 'done-elsewhere-project'],
  )
})
