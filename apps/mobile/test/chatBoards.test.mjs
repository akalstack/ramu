import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { boardDone, boardRows, chatBoard, projectOf, threadsButton } = appModule('runtime/chatBoards')
const { queuedByThread, waitingOutbox } = appModule('runtime/waitingOutbox')

// As the phone holds a thread: `id` names the host too, while the host's links (`reportsTo`, `startedFrom`) do not.
const thread = (id, host = 'a', extra = {}) => ({
  id: `${host}:${id}`,
  taskId: id,
  computerId: host,
  projectId: 'p',
  status: 'idle',
  createdAt: 1,
  lastActiveAt: 1,
  ...extra,
})
const chat = (id, extra) =>
  thread(id, 'a', { projectId: 'no-project', channel: { id: 'ramu-chat', name: 'Ramu', inApp: true }, ...extra })
const helper = (id, extra) => thread(id, 'a', { reportsTo: 'chat', ...extra })
const shape = (rows) =>
  rows.map((row) =>
    row.kind === 'head' ? `${row.group}:${row.count}` : row.kind === 'thread' ? row.chat.taskId : row.kind,
  )

const folds =
  (...groups) =>
  (group) =>
    !groups.includes(group)

test('a chat’s list holds its threads on every host, Done closed to its count, archived ones left out', () => {
  const chats = [
    chat('chat', { startedElsewhere: ['away'] }),
    helper('runs', { status: 'running' }),
    helper('asks', { status: 'needs-input' }),
    helper('old', { doneAt: 5 }),
    helper('older', { doneAt: 2 }),
    helper('gone', { status: 'archived' }),
    thread('away', 'b', { status: 'running', createdAt: 2, startedFrom: { host: 'A', taskId: 'chat', title: null } }),
    thread('own'),
  ]
  const board = chatBoard(chats, 'a:chat')
  const part = { rows: boardDone(board), total: 9, exact: true, line: { state: 'ready', count: 7 } }
  assert.deepEqual(shape(boardRows(board, folds('done'), part, ['Mac'])), [
    'needs-you:1',
    'asks',
    'working:2',
    'runs',
    'away',
    'done:9',
  ])
  assert.deepEqual(shape(boardRows(board, folds(), part, ['Mac'])).slice(-5), [
    'done:9',
    'old',
    'older',
    'older',
    'missing',
  ])
  assert.equal(boardRows(board, folds(), { ...part, line: null }, []).at(-1).kind, 'thread')
  // Any group folds to its heading, which keeps its count.
  const folded = boardRows(board, folds('needs-you', 'done'), part, [])
  assert.deepEqual(shape(folded), ['needs-you:1', 'working:2', 'runs', 'away', 'done:9'])
  assert.deepEqual(
    folded.filter((row) => row.kind === 'head').map((row) => row.folded),
    [true, false, true],
  )
  // One whose done threads are all still on the host has its Done all the same.
  assert.deepEqual(shape(boardRows(chatBoard([], 'a:chat'), folds('done'), { ...part, rows: [] }, [])), ['done:9'])
  assert.deepEqual(
    board.status.map((part) => part.text),
    ['{0} working', '1 needs you'],
  )
})

test('the button counts the threads not done, and stands for the one thread its number means', () => {
  const button = (threads, doneHeld) => {
    const counts = threadsButton(chatBoard([chat('chat'), ...threads], 'a:chat'), doneHeld)
    return counts && [counts.open, counts.needsYou, counts.only && `${counts.only.group}:${counts.only.thread.id}`]
  }
  const old = helper('old', { doneAt: 5 })
  const older = helper('older', { doneAt: 2 })
  const runs = helper('runs', { status: 'running' })
  const runs2 = helper('runs2', { status: 'running' })
  const rests = helper('rests')
  const asks = helper('asks', { status: 'needs-input' })
  assert.equal(button([]), null)
  // None open: the one done thread, unless a host may hold more of them.
  assert.deepEqual(button([old]), [0, 0, 'done:a:old'])
  assert.deepEqual(button([old], false), [0, 0, null])
  assert.deepEqual(button([old, older]), [0, 0, null])
  // One open, with or without done ones, whatever is still on a host.
  assert.deepEqual(button([runs]), [1, 0, 'working:a:runs'])
  assert.deepEqual(button([runs, old, older], false), [1, 0, 'working:a:runs'])
  // The amber count is the number on it.
  assert.deepEqual(button([runs, rests, asks]), [3, 1, 'needs-you:a:asks'])
  assert.deepEqual(button([runs, asks, helper('asks2', { status: 'needs-input' })]), [3, 2, null])
  // Several open, in one group or in more.
  assert.deepEqual(button([runs, runs2, rests]), [3, 0, null])
  assert.deepEqual(button([runs, runs2]), [2, 0, null])
})

test('the button stands for one thread on another host too', () => {
  const away = thread('away', 'b', {
    status: 'running',
    startedFrom: { host: 'A', taskId: 'chat', title: null },
  })
  const board = chatBoard([chat('chat', { startedElsewhere: ['away'] }), away], 'a:chat')
  assert.equal(threadsButton(board).only.thread, away)
})

test('a chat keeps its board while only other threads change, and its words while they read the same', () => {
  const chats = [chat('chat'), helper('runs', { status: 'running' }), thread('own')]
  const before = chatBoard(chats, 'a:chat')
  assert.equal(chatBoard([chats[0], chats[1], { ...chats[2], lastActiveAt: 9 }], 'a:chat'), before)
  const wrote = chatBoard([chats[0], { ...chats[1], lastActiveAt: 9 }, chats[2]], 'a:chat')
  assert.notEqual(wrote, before)
  assert.equal(wrote.status, before.status)
  // A page still drawn from the earlier list reads the board it had.
  assert.equal(chatBoard(chats, 'a:chat'), before)
})

test('several hundred threads are grouped once however many rows read them', () => {
  const chats = [chat('chat'), ...Array.from({ length: 400 }, (_, n) => helper(`t${n}`, { status: 'running' }))]
  const board = chatBoard(chats, 'a:chat')
  for (let read = 0; read < 1000; read++) assert.equal(chatBoard(chats, 'a:chat'), board)
  assert.equal(board.threads.length, 400)
})

test('only messages that are stuck count on a thread’s row', () => {
  const hosts = [
    { id: 'a', status: 'online' },
    { id: 'b', status: 'offline' },
  ]
  const item = (chatId, computerId, extra) => ({ kind: 'message', chatId, computerId, ...extra })
  const waiting = waitingOutbox(
    [
      item('a:1', 'a', { state: 'sending' }),
      item('a:2', 'a', { state: 'refused' }),
      item('b:1', 'b'),
      item('b:1', 'b'),
      item('b:new', 'b', { kind: 'chat' }),
      item('b:2', 'b', { state: 'accepted' }),
    ],
    hosts,
  )
  assert.deepEqual(
    [...queuedByThread(waiting)],
    [
      ['a:2', { count: 1, attention: true }],
      ['b:1', { count: 2, attention: false }],
    ],
  )
})

test('a thread names the project it is one of, on another host too', () => {
  const chats = [chat('chat', { startedElsewhere: ['two'] }), helper('one'), thread('two', 'b'), thread('alone')]
  assert.equal(projectOf(chats, 'a:one'), 'a:chat')
  assert.equal(projectOf(chats, 'b:two'), 'a:chat')
  assert.equal(projectOf(chats, 'a:alone'), undefined)
  assert.equal(projectOf(chats, 'a:chat'), undefined)
})
