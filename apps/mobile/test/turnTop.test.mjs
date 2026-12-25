import { test } from 'node:test'
import assert from 'node:assert/strict'
import { transcript } from '../src/runtime/transcript.ts'
import { foldTurns } from '../src/runtime/turns.ts'
import { summaryAliases, turnTopRow } from '../src/runtime/turnTop.ts'

// Sending from the phone while the agent is idle, keyed as the thread screen keys its list: the message on its way
// with the turn's top under it, the host's copy arriving, then the host reporting the turn with its counting row.

const history = [
  { kind: 'user', text: 'ask', at: 1_000 },
  { kind: 'text', text: 'answer', at: 1_100 },
  { kind: 'result', isError: false, text: '', costUsd: null, at: 1_200 },
]
const echoed = [...history, { kind: 'user', text: 'next', messageId: 'out-1', at: 30_000 }]

/** The thread screen's keys, kept from one frame to the next as it keeps them. */
function screen() {
  const aliases = new Map()
  let shownKeys = []
  const rowKey = (row) => aliases.get(row.id) ?? row.id
  return ({ events, running, pending = [], turnStart }) => {
    const pageRows = foldTurns(transcript(events), running, false, undefined, [], pending.length > 0)
    // The host's copy of a message is named by the id it was sent under, so it takes over the row it was drawn in.
    for (const row of pageRows)
      if (row.kind === 'user' && row.messageId) aliases.set(row.id, `pending:${row.messageId}`)
    for (const [row, key] of summaryAliases(pageRows, shownKeys, rowKey, (id) => aliases.has(id))) aliases.set(row, key)
    const onTheWay = pending.map((item) => ({ kind: 'pending', id: `pending:${item.id}` }))
    const lastSent = [...pageRows, ...onTheWay].findLast((row) => row.kind === 'user' || row.kind === 'pending')
    const rows = [...pageRows, ...onTheWay, ...(turnStart ? [turnTopRow(rowKey(lastSent), say, turnStart.since)] : [])]
    shownKeys = rows.map(rowKey)
    return { keys: shownKeys, rows }
  }
}

const out = { id: 'out-1', text: 'next' }

const say = (text, values = {}) => text.replace('{0}', values[0] ?? '')

test('from Send to the counting row, the turn keeps its message and top rows under the same keys', () => {
  const draw = screen()
  const idle = draw({ events: history, running: false })
  const sent = draw({ events: history, running: false, pending: [out], turnStart: {} })
  const taken = draw({ events: echoed, running: false, turnStart: { since: 30_000 } })
  const started = draw({ events: echoed, running: true })
  const end = ['pending:out-1', 'turn-top:pending:out-1']
  assert.deepEqual(sent.keys, [...idle.keys, ...end])
  assert.deepEqual(taken.keys, sent.keys)
  assert.deepEqual(started.keys, sent.keys)
  // The host's own rows are what is drawn in the end: its message, and the turn's counting row in the top's place.
  assert.deepEqual(
    started.rows.slice(-2).map((row) => [row.kind, row.running?.text]),
    [
      ['user', undefined],
      ['summary', 'Working for {0}'],
    ],
  )
  // The turn finishing folds its steps into the same row.
  const done = draw({
    events: [
      ...echoed,
      { kind: 'tool-use', toolUseId: 't', name: 'Bash', title: 'run', summary: 't', toolKind: 'execute', at: 30_100 },
      { kind: 'tool-result', toolUseId: 't', summary: 'ok', isError: false, at: 30_200 },
      { kind: 'text', text: 'done', at: 30_300 },
      { kind: 'result', isError: false, text: '', costUsd: null, at: 30_400 },
    ],
    running: false,
  })
  assert.deepEqual(done.keys.slice(idle.keys.length, idle.keys.length + 2), end)
  assert.equal(done.rows[idle.keys.length + 1].kind, 'summary')
})

test('the host reporting the turn together with its copy of the message changes no key either', () => {
  const draw = screen()
  const sent = draw({ events: history, running: false, pending: [out], turnStart: {} })
  assert.deepEqual(draw({ events: echoed, running: true }).keys, sent.keys)
})

test('the turn top is drawn as the counting row it becomes, counting once the host has the message', () => {
  assert.deepEqual(turnTopRow('pending:a', say, undefined), {
    kind: 'summary',
    id: 'turn-top:pending:a',
    label: 'Working',
    items: [],
  })
  assert.deepEqual(turnTopRow('pending:a', say, 5).running, { since: 5, text: 'Working for {0}' })
})

test('a finished turn still folds into a summary row under the key of the first step it replaces', () => {
  const rows = [
    { kind: 'user', id: 'u' },
    { kind: 'summary', id: 'summary-u', label: 'Worked', items: [] },
    { kind: 'text', id: 'reply' },
  ]
  const found = summaryAliases(
    rows,
    ['u', 'tool-1', 'tool-2', 'reply'],
    (row) => row.id,
    () => false,
  )
  assert.deepEqual([...found], [['summary-u', 'tool-1']])
  // A message on its way keeps its key for the host's copy of it.
  assert.deepEqual(
    [
      ...summaryAliases(
        rows,
        ['u', 'pending:x', 'reply'],
        (row) => row.id,
        () => false,
      ),
    ],
    [],
  )
})

test('a message named by id keeps its row through every reading of the thread', () => {
  const rows = (events) => transcript(events).filter((row) => row.kind === 'user')
  const sent = { kind: 'user', text: 'next', messageId: 'out-1', at: 30_000 }
  const [first] = rows([sent])
  const read = rows([...history, sent]).at(-1)
  assert.equal(first.messageId, 'out-1')
  assert.equal(read.messageId, 'out-1')
  assert.deepEqual(rows([{ ...sent, mergedIds: ['out-2'] }])[0].mergedIds, ['out-2'])
})

test('a turn under a goal counts the goal’s time at its top', () => {
  assert.equal(turnTopRow('pending:a', say, 5, true).running.text, 'Working on goal for {0}')
})
