import { test } from 'node:test'
import assert from 'node:assert/strict'
import { transcript } from '../src/runtime/transcript.ts'

test('a report from another thread keeps its sender, so it draws as that thread’s note and not the person’s bubble', () => {
  const from = { kind: 'thread-report', taskId: 't-2', title: 'Ship it', outcome: 'failed', detail: 'Build failed.' }
  const [report, own] = transcript([
    { kind: 'user', text: 'Report from the thread "Ship it": it failed.', at: 1, from },
    { kind: 'user', text: 'Try again', at: 2 },
  ])
  assert.deepEqual(report.from, from)
  assert.equal(own.from, undefined)
})

test('a settings change the agent asked for draws as its card, read from the host by id', () => {
  const [card] = transcript([{ kind: 'settings-change', cardId: 'card-1', at: 1 }])
  assert.equal(card.kind, 'settings-change')
  assert.equal(card.cardId, 'card-1')
})

test('a tool suggestion draws as its card, read from the host by id like the desktop’s', () => {
  const [card] = transcript([{ kind: 'tool-suggestion', cardId: 'card-2', at: 1 }])
  assert.equal(card.kind, 'tool-suggestion')
  assert.equal(card.cardId, 'card-2')
})

test('agents stay where they started, also from before what is loaded and when recovered, as new messages arrive', () => {
  const agent = (agentId, extra = {}) => ({
    kind: 'agent',
    agentId,
    name: agentId,
    status: 'stopped',
    taskType: 'local_agent',
    ...extra,
  })
  const kinds = (events) => transcript(events).map((item) => (item.kind === 'text' ? item.text : item.kind))
  // No message of the person's comes before the first agent: the thread's earlier turns are not loaded.
  const early = [agent('a'), { kind: 'text', text: 'one', at: 1 }, { kind: 'user', text: 'next', at: 2 }]
  assert.deepEqual(kinds([...early, { kind: 'text', text: 'two', at: 3 }]), ['agents', 'one', 'user', 'two'])
  // Recovered after a restart, between two replies.
  const recovered = [
    { kind: 'user', text: 'go', at: 1 },
    { kind: 'text', text: 'before', at: 2 },
    agent('b', { recovered: true }),
    { kind: 'text', text: 'after', at: 3 },
    { kind: 'user', text: 'more', at: 4 },
    { kind: 'text', text: 'latest', at: 5 },
  ]
  assert.deepEqual(kinds(recovered), ['user', 'before', 'agents', 'after', 'user', 'latest'])
})

test('a sent answer keeps its questions and answers, as on the desktop, even with the question’s card above', async () => {
  const { parseAnswerMessage } = await import('@ramu/shared/chat/questions')
  const text =
    'Answer to your earlier question (request q-1). Apply these answers if still relevant; if work is already complete, explain any changes needed.\n\nWhich **plan**?\nStarter'
  const rows = transcript([
    { kind: 'question', requestId: 'q-1', questions: [{ question: 'Which **plan**?', options: [] }], at: 1 },
    { kind: 'user', text, at: 2 },
  ])
  const sent = rows.find((row) => row.kind === 'user')
  assert.ok(sent, 'the answer is drawn by the answered note, not a bare divider')
  assert.equal(parseAnswerMessage(sent.raw ?? sent.text)?.requestId, 'q-1')
})

test('a delivery draws as one card where it started, with every step since, as on the desktop', () => {
  const step = (deliveryId, entry) => ({ kind: 'delivery', deliveryId, entries: [entry] })
  const items = transcript([
    step('d1', { step: 'requested', by: 'thread', at: 1 }),
    { kind: 'text', text: 'Delivering now.', at: 2 },
    step('d1', { step: 'queued', position: 2, at: 3 }),
    step('d1', { step: 'landed', branch: 'main', commit: 'abc1234def', pushed: true, at: 4 }),
  ])
  assert.deepEqual(
    items.map((item) => item.kind),
    ['delivery', 'text'],
  )
  assert.deepEqual(
    items[0].entries.map((entry) => entry.step),
    ['requested', 'queued', 'landed'],
  )
})

test('a thread that continued in a fresh session shows one line, as a compaction does, not a handoff card', () => {
  const settings = { provider: 'claude-code', model: 'opus', effort: null, access: 'full', autoFallback: true }
  const [row] = transcript([
    {
      kind: 'settings',
      settings,
      previous: settings,
      reason: 'Continued in a fresh session',
      handoff: true,
      handoffInfo: { cause: 'continued', mode: 'full', fromSeq: 4 },
      at: 1,
    },
  ])
  assert.equal(row.kind, 'note')
  assert.equal(row.icon, 'compaction')
  assert.equal(row.title, 'Continued in a fresh session')
  assert.equal(row.settings, undefined)
})
