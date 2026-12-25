import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { boardRows, chatBoard, threadsButton } = appModule('runtime/chatBoards')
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
  assert.deepEqual(shape(boardRows(board, false, true)), ['needs-you:1', 'asks', 'working:2', 'runs', 'away', 'done:2'])
  assert.deepEqual(shape(boardRows(board, true, true)).slice(-4), ['done:2', 'old', 'older', 'older'])
  assert.equal(boardRows(board, true, true).at(-1).kind, 'older')
  assert.equal(boardRows(board, true, false).at(-1).kind, 'thread')
  assert.deepEqual(
    board.status.map((part) => part.text),
    ['{0} working', '1 needs you'],
  )
})

test('the button counts the threads not done, and those that need the person apart', () => {
  const chats = [chat('chat'), helper('asks', { status: 'needs-input' }), helper('old', { doneAt: 5 })]
  assert.deepEqual(threadsButton(chatBoard(chats, 'a:chat')), { open: 1, needsYou: 1 })
  assert.deepEqual(threadsButton(chatBoard([chats[0], chats[2]], 'a:chat')), { open: 0, needsYou: 0 })
  assert.equal(threadsButton(chatBoard([chats[0]], 'a:chat')), null)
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
