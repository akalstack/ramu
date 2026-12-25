import assert from 'node:assert/strict'
import test from 'node:test'
import { HEADROOM, hostOf, phoneStore, transcriptOf, until, wait } from './storeHarness.mjs'

/** A tap shows its effect within this long, whatever the host does; a frame is 16 ms. */
const AT_ONCE_MS = 100 * HEADROOM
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
async function working(t, within) {
  const thread = { id: 't0', state: 'running', events: transcriptOf(41) }
  for (const event of requests) thread.events.push({ seq: thread.events.length + 1, event })
  const host = hostOf([thread])
  const held = []
  const phone = await phoneStore(t, {
    within,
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
  [
    'Reorder the waiting messages',
    (s, id) => s.reorderQueued(id, ['second', 'first']),
    (w) => w.chat().queue[0].id === 'second',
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

/** Takes the thread back to its second question, on a host that answers only when told to. */
async function takenBack(t) {
  const w = await working(t)
  const all = w.chat().items.length
  const message = w.chat().items.findLast((item) => item.kind === 'user')
  const rewind = w.phone.store.rewindThread(w.id, message.seq, () =>
    w.phone.store.invoke('h', 'agent.rewind', 's-t0', message.seq),
  )
  rewind.catch(() => {})
  return { ...w, all, message, rewind }
}

test('changing a sent message takes the conversation back at once, and what is sent meanwhile goes out after it', async (t) => {
  const w = await takenBack(t)
  const shows = () => w.chat().items.some((item) => item.id === w.message.id)
  await atOnce(() => !shows(), 'the conversation without the message')
  assert.ok(w.chat().items.length > 0, 'what came before it stays')
  const sent = w.phone.store.send(w.id, 'Changed words', 'send')
  await until(() => w.phone.store.outbox.length === 1, 'the changed message on screen')
  await wait(60)
  assert.deepEqual(
    w.held.map((call) => call.method),
    ['agent.rewind'],
    'nothing is sent that the host would remove with the rest',
  )
  w.held[0].resolve(null)
  await w.rewind
  await sent
  await until(() => w.held.some((call) => call.method === 'agent.submit'), 'the changed message to go out')
})

test('a refused change brings the messages back and does not send the changed one', async (t) => {
  const w = await takenBack(t)
  await until(() => w.chat().items.length < w.all, 'the conversation taken back')
  const sent = w.phone.store.send(w.id, 'Changed words', 'send')
  w.held[0].reject(new Error('The host refused'))
  await assert.rejects(w.rewind, /The host refused/)
  await assert.rejects(sent, /The host refused/)
  await until(() => w.chat().items.length === w.all, 'the messages to come back')
  assert.equal(w.phone.store.outbox.length, 0)
  assert.equal(w.held.length, 1)
})

test('a project moves at once, stays while older reads land, and goes back when the host refuses', async (t) => {
  const project = (id) => ({ id, name: id, root: `/${id}`, repos: [], createdAt: 1 })
  let projects = ['a', 'b', 'c'].map(project)
  const held = []
  const host = hostOf([{ id: 't0', events: transcriptOf(2) }])
  const phone = await phoneStore(t, {
    answer: (method, args) =>
      method === 'projects.list'
        ? projects
        : method === 'repos.list'
          ? []
          : method === 'projects.reorder'
            ? new Promise((resolve, reject) => held.push({ args, resolve, reject }))
            : host(method, args),
  })
  const order = () => phone.store.projects.map((entry) => entry.id.slice(2)).join('')
  await until(() => order() === 'abc', 'the projects')
  const moved = phone.store.reorderProjects('h', ['b', 'a', 'c'])
  await atOnce(() => order() === 'bac', 'the move')
  await phone.store.refresh('h')
  await wait(20)
  assert.equal(order(), 'bac', 'a read with the old order does not move it back')
  projects = ['b', 'a', 'c'].map(project)
  held[0].resolve(null)
  await moved
  await wait(50)
  assert.equal(order(), 'bac')
  const refused = phone.store.reorderProjects('h', ['b', 'c', 'a'])
  await atOnce(() => order() === 'bca', 'the second move')
  held[1].reject(new Error('The host refused'))
  await assert.rejects(refused, /The host refused/)
  await until(() => order() === 'bac', 'the order to go back')
})

test('a routine pauses and leaves its list at once, and a refusal puts it back', async (t) => {
  const routines = [{ id: 'r', name: 'Nightly', state: 'active', nextRunAt: 1, rule: {}, targetTaskId: null }]
  const held = []
  const host = hostOf([{ id: 't0', events: transcriptOf(2) }])
  let work
  await phoneStore(t, {
    within: (load, React) => {
      const { BackgroundWorkProvider, useBackgroundWork } = load('runtime/backgroundWork')
      const Reader = () => ((work = useBackgroundWork()), null)
      return React.createElement(BackgroundWorkProvider, null, React.createElement(Reader))
    },
    answer: (method, args) => {
      if (method === 'routines.list') return routines
      if (method === 'routines.runs') return []
      if (method === 'learning.get' || method === 'resources.host') return null
      return method.startsWith('routines.')
        ? new Promise((resolve, reject) => held.push({ method, resolve, reject }))
        : host(method, args)
    },
  })
  const listed = () =>
    work
      .of('h')
      .routines.map((routine) => routine.state)
      .join()
  await until(() => listed() === 'active', 'the routine')
  const paused = work.pauseRoutine('h', 'r', true)
  await atOnce(() => listed() === 'paused', 'the pause')
  await work.reload('h')
  await wait(20)
  assert.equal(listed(), 'paused', 'a read from before the host paused it changes nothing')
  routines[0] = { ...routines[0], state: 'paused' }
  held[0].resolve(null)
  await paused
  assert.equal(listed(), 'paused')
  const removed = work.deleteRoutine('h', 'r')
  await atOnce(() => listed() === '', 'the routine to leave')
  held[1].reject(new Error('The host refused'))
  await assert.rejects(removed, /The host refused/)
  await until(() => listed() === 'paused', 'the routine to come back')
})

test('a switch shows where it was put, and goes back only when the host refused', async (t) => {
  let shown
  let set
  let answer
  let read
  await phoneStore(t, {
    answer: hostOf([{ id: 't0', events: transcriptOf(2) }]),
    within: (load, React) => {
      const { useSwitch } = load('runtime/useSwitch')
      const Switch = () => {
        const [value, setValue] = React.useState(false)
        read = setValue
        ;[shown, set] = useSwitch(value, () => new Promise((resolve, reject) => (answer = { resolve, reject })))
        return null
      }
      return React.createElement(Switch)
    },
  })
  set(true)
  await atOnce(() => shown, 'the switch')
  answer.resolve(false)
  await until(() => !shown, 'a refusal said elsewhere to take it back')
  set(true)
  await until(() => shown, 'the switch')
  answer.reject(new Error('Host is offline'))
  await until(() => !shown, 'a failure to take it back')
  set(true)
  await until(() => shown, 'the switch')
  answer.resolve(undefined)
  await wait(20)
  assert.ok(shown, 'it stays until its setting is read again')
  read(true)
  await wait(20)
  assert.ok(shown)
  read(false)
  await until(() => !shown, 'what the host says later')
})

test('an answered request never asks again while the open thread waits to be drawn', async (t) => {
  let scroll
  const w = await working(t, (load) => ((scroll = load('runtime/scrollBusy').scrollBusy), null))
  t.after(() => scroll.set(false))
  w.phone.store.decide(w.id, 'allow-me', 'allow')
  const decided = () => w.item('allow-me').decision
  await until(() => decided() === 'allow', 'the answer')
  // The person scrolls, which holds back what the host sends, and the host records the answer and agrees.
  scroll.set(true)
  const event = { kind: 'request-resolved', requestId: 'allow-me', outcome: 'allowed' }
  w.phone.push('agent:event', { sessionId: 's-t0', seq: 60, revision: 60, event })
  w.held[0].resolve(null)
  await wait(20)
  await w.phone.store.refresh('h')
  for (let at = 0; at < 20; at++) {
    assert.equal(decided(), 'allow')
    await wait(10)
  }
  scroll.set(false)
  await until(() => w.item('allow-me').outcome === 'allowed', 'the thread as the host has it')
  await wait(50)
  assert.equal(decided(), 'allow')
})
