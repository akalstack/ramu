import { test } from 'node:test'
import assert from 'node:assert/strict'
import { transcript } from '../src/runtime/transcript.ts'
import { foldTurns, rowsShowRun } from '../src/runtime/turns.ts'
import { handOver } from '../src/runtime/sentRow.ts'
import { sameRowChat } from '../src/runtime/rowRedraw.ts'
import { shareRows } from '../src/runtime/shareRows.ts'

// Sending from the phone, as the thread screen draws it: the message on its way, the thread turning busy, the host's
// copy arriving with the turn's "Working for" row, and that row's clock ticking. Each step counts the rows on screen
// the list would draw again.

const tool = (id, at, isError = false) => [
  { kind: 'tool-use', toolUseId: id, name: 'Bash', title: `run ${id}`, summary: id, toolKind: 'execute', at },
  { kind: 'tool-result', toolUseId: id, summary: 'ok', isError, at },
]
const turn = (n, at) => [
  { kind: 'user', text: `ask ${n}`, at },
  { kind: 'thinking', text: 'planning', at: at + 100 },
  ...tool(`a${n}`, at + 200),
  ...tool(`b${n}`, at + 300),
  { kind: 'text', text: `answer ${n}`, at: at + 400 },
  { kind: 'result', isError: false, text: '', costUsd: null, at: at + 500 },
]
const history = [...turn(1, 1_000), ...turn(2, 10_000), ...turn(3, 20_000)]
const chat = (status, events) => ({
  id: 'c',
  computerId: 'h',
  sessionId: 's',
  taskId: 't',
  status,
  executionState: status,
  provider: 'claude-code',
  model: 'm',
  items: transcript(events),
})
const STREAMS = ['thinking', 'text', 'tool', 'tools']

/** What the screen draws for a chat: its rows, and which of them streams. */
function frame(chat, sending, previous) {
  const running = chat.status === 'running'
  const rows = shareRows(previous?.rows, foldTurns(chat.items, running, false, undefined, [], sending))
  const live = rowsShowRun(chat.items, running, sending)
  return { chat, rows, streaming: (row) => STREAMS.includes(row.kind) && live && row === rows.at(-1) }
}

/** The rows of `before` still on screen in `after` that the list draws again. */
function redrawn(before, after) {
  const old = new Map(before.rows.map((row) => [row.id, row]))
  return after.rows.filter((row) => {
    const was = old.get(row.id)
    return (
      was &&
      (was !== row || before.streaming(was) !== after.streaming(row) || !sameRowChat(before.chat, after.chat, row.kind))
    )
  }).length
}

test('sending, the thread turning busy and the host copy arriving redraw no row already on screen', () => {
  const idle = frame(chat('idle', history), false)
  const sent = frame(chat('idle', history), true, idle)
  assert.equal(sent.rows, idle.rows)
  // The host reports the thread busy before its copy of the message: the answer above keeps its footer and stays put.
  const busy = frame(chat('running', history), true, sent)
  assert.equal(busy.rows, idle.rows)
  assert.equal(redrawn(sent, busy), 0)
  const echoed = [...history, { kind: 'user', text: 'next', at: 30_000 }]
  const started = frame(chat('running', echoed), false, busy)
  assert.equal(redrawn(busy, started), 0)
  // Only the message and its "Working for" row are new, in that order at the end.
  assert.deepEqual(
    started.rows.slice(idle.rows.length).map((row) => [row.kind, row.running?.text]),
    [
      ['user', undefined],
      ['summary', 'Working for {0}'],
    ],
  )
  assert.deepEqual(started.rows.slice(0, idle.rows.length), idle.rows)
})

test('the host copy of a sent message takes the row it was drawn in, so it keeps its key', () => {
  const echoed = transcript([...history, { kind: 'user', text: 'next', at: 30_000 }])
  const drawn = new Set(foldTurns(transcript(history), false, false).map((row) => row.id))
  const { arrived } = handOver([{ id: 'out-1', text: 'next' }], [], [], echoed, (id) => drawn.has(id))
  assert.deepEqual([...arrived], [[echoed.at(-1).id, 'out-1']])
})

test('the clock of the "Working for" row is not in the rows, so its ticks redraw none of them', () => {
  const events = [...history, { kind: 'user', text: 'next', at: 30_000 }, ...tool('c', 31_000)]
  const first = frame(chat('running', events), false)
  const later = frame(chat('running', events), false, first)
  assert.equal(later.rows, first.rows)
  const counting = first.rows.find((row) => row.kind === 'summary' && row.running)
  assert.deepEqual(counting.running, { since: 30_000, text: 'Working for {0}' })
})

test('a turn starting or ending redraws only the rows whose tools offer Move to background', () => {
  const redraw = (events) => {
    const idle = chat('idle', events)
    const busy = { ...idle, status: 'running', executionState: 'running' }
    return frame(idle, false)
      .rows.filter((row) => !sameRowChat(idle, busy, row.kind))
      .map((row) => row.kind)
  }
  // Finished turns fold their tools: none of their rows reads whether the thread runs.
  assert.deepEqual(redraw(history), [])
  // A failed call stays in view after its turn: only that row.
  assert.deepEqual(redraw([...history, { kind: 'user', text: 'next', at: 30_000 }, ...tool('c', 31_000, true)]), [
    'tool',
  ])
  // Rows that read the whole chat still follow every change to it.
  const idle = chat('idle', history)
  assert.equal(sameRowChat(idle, { ...idle, preview: 'x' }, 'error'), false)
  assert.equal(sameRowChat(idle, { ...idle, preview: 'x' }, 'text'), true)
  assert.equal(sameRowChat(idle, { ...idle, model: 'other' }, 'text'), false)
})

test('a message on its way leaves the running turn above it live while it streams', () => {
  const items = transcript([{ kind: 'user', text: 'go', at: 1_000 }, ...tool('a', 2_000)])
  // A steer or a queued message sent while the turn runs does not stop it streaming.
  assert.equal(rowsShowRun(items, true, true), true)
  assert.equal(rowsShowRun(transcript(history), true, true), false)
  assert.equal(rowsShowRun(transcript(history), true, false), true)
  assert.equal(rowsShowRun(transcript(history), false, true), false)
})

test('a store update while a message is on its way gives the list the same rows, so none is drawn again', () => {
  const rows = frame(chat('idle', history), true).rows
  const outbox = { id: 'out-1', text: 'next', state: 'sending', createdAt: 30_000 }
  const list = (item) => [...rows, { kind: 'pending', id: `pending:${item.id}`, outbox: item }]
  const shown = shareRows([], list(outbox))
  // Another thread streams: this screen builds its list again from the same outbox entry, copied by the store.
  assert.equal(shareRows(shown, list({ ...outbox })), shown)
  // The entry changing (accepted by the host) is a change.
  const accepted = shareRows(shown, list({ ...outbox, state: 'accepted' }))
  assert.notEqual(accepted, shown)
  assert.equal(accepted.at(-2), shown.at(-2))
})
