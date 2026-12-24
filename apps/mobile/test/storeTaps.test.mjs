import assert from 'node:assert/strict'
import test from 'node:test'
import { hostOf, phoneStore, transcriptOf, until, wait } from './storeHarness.mjs'

/** A tap shows its effect within this long, whatever the host does; a frame is 16 ms. */
const AT_ONCE_MS = 100
const goal = { id: 'g', objective: 'Ship it', status: 'active', turns: 1, reason: '', updatedAt: 1 }
const requests = [
  { kind: 'permission-request', requestId: 'allow-me', toolName: 'Bash', title: 'Run it', detail: 'pnpm test' },
  { kind: 'permission-request', requestId: 'deny-me', toolName: 'Bash', title: 'Push it', detail: 'git push' },
  { kind: 'question', requestId: 'ask', questions: [{ question: 'Which one?', options: [{ label: 'A' }] }] },
  {
    kind: 'question',
    requestId: 'ask-two',
    grouping: 'independent',
    questions: [
      { id: 'one', question: 'First?', options: [] },
      { id: 'two', question: 'Second?', options: [] },
    ],
  },
  { kind: 'secret-request', requestId: 'token', label: 'Token', reason: 'To deploy' },
  {
    kind: 'queue',
    messages: ['first', 'second'].map((id) => ({ id, text: `Say ${id}`, mode: 'queue' })),
    paused: false,
  },
  { kind: 'goal', goal },
]

/** A thread at work with everything a person can tap, on a host that answers its reads and then only when told to. */
async function working(t) {
  const thread = { id: 't0', state: 'running', events: transcriptOf(41) }
  for (const event of requests) thread.events.push({ seq: thread.events.length + 1, event })
  const host = hostOf([thread])
  const held = []
  const phone = await phoneStore(t, {
    answer: (method, args) =>
      method.startsWith('agent.') && !['agent.changes', 'agent.tail', 'agent.goal', 'agent.catalog'].includes(method)
        ? new Promise((resolve, reject) => held.push({ method, args, resolve, reject }))
        : host(method, args),
  })
  await until(() => phone.store.threadReads.h === 'read', 'the list')
  const close = phone.store.watch('h', ['agent:event'], { 'agent:event': ['s-t0'] })
  t.after(close)
  await phone.store.caughtUp('h', 's-t0')
  const chat = () => phone.store.chats[0]
  await until(() => chat().goal && chat().queue.length === 2, 'the thread')
  return { phone, held, chat, id: chat().id, item: (request) => chat().items.find((entry) => entry.id === request) }
}
async function atOnce(shows, what) {
  const from = performance.now()
  await until(shows, what, 1000)
  const took = performance.now() - from
  assert.ok(took < AT_ONCE_MS, `${what} took ${took.toFixed(0)} ms`)
}

const TAPS = [
  ['Allow', (s, id) => s.decide(id, 'allow-me', 'allow'), (w) => w.item('allow-me').decision === 'allow'],
  ['Deny', (s, id) => s.decide(id, 'deny-me', 'deny'), (w) => w.item('deny-me').decision === 'deny'],
  ['Answer', (s, id) => s.answer(id, 'ask', { 'Which one?': 'A' }), (w) => w.item('ask').outcome === 'answered'],
  ['Dismiss', (s, id) => s.answer(id, 'ask', { _: 'Dismissed' }), (w) => w.item('ask').outcome === 'dismissed'],
  [
    'One of two answers',
    (s, id) => s.answer(id, 'ask-two', { one: 'Yes' }),
    (w) => !w.item('ask-two').outcome && w.item('ask-two').questions.length === 1,
  ],
  [
    'Save a secret',
    (s, id) => s.answerSecret(id, 'token', { type: 'save', secret: 'x' }),
    (w) => w.item('token').outcome === 'saved',
  ],
  ['Stop', (s, id) => s.stop(id), (w) => w.chat().stopping === true],
  ['Remove a waiting message', (s, id) => s.removeQueued(id, 'first'), (w) => w.chat().queue.length === 1],
  [
    'Edit a waiting message',
    (s, id) => s.editQueued(id, 'first', 'New words'),
    (w) => w.chat().queue[0].text === 'New words',
  ],
  ['Pause the goal', (s, id) => s.toggleGoal(id), (w) => w.chat().goal.status === 'paused'],
  ['Clear the goal', (s, id) => s.clearGoal(id), (w) => w.chat().goal === null],
]

for (const [name, tap, shown] of TAPS)
  test(`${name} shows at once on a host that never answers, and is taken back when it refuses`, async (t) => {
    const w = await working(t)
    assert.ok(!shown(w))
    tap(w.phone.store, w.id)
    await atOnce(() => shown(w), name)
    assert.equal(w.held.length, 1, 'asked once')
    await wait(20)
    assert.ok(shown(w), 'and stays while the host is silent')
    w.held[0].reject(new Error('The host refused'))
    await until(() => !shown(w), 'the tap to be taken back')
    await until(() => w.phone.store.error === 'The host refused', 'the reason')
  })

test('a second tap on the goal resumes what the first paused, before the host answered either', async (t) => {
  const w = await working(t)
  w.phone.store.toggleGoal(w.id)
  await until(() => w.chat().goal.status === 'paused', 'the pause')
  w.phone.store.toggleGoal(w.id)
  await until(() => w.chat().goal.status === 'active', 'the resume')
  assert.deepEqual(
    w.held.map((call) => call.args[1]),
    ['pause', 'resume'],
  )
})

test('a stop belongs to the turn it stopped', async (t) => {
  const w = await working(t)
  w.phone.store.stop(w.id)
  await until(() => w.chat().stopping, 'the stop')
  const at = 1_790_000_100_000
  w.phone.push('agent:event', {
    sessionId: 's-t0',
    seq: 60,
    revision: 60,
    event: { kind: 'result', isError: false, text: '', costUsd: null, at },
  })
  w.phone.push('agent:event', {
    sessionId: 's-t0',
    seq: 61,
    revision: 61,
    event: { kind: 'user', text: 'Next', at: at + 1 },
  })
  await until(() => !w.chat().stopping, 'the next turn to read as working')
  assert.equal(w.chat().status, 'running')
})
