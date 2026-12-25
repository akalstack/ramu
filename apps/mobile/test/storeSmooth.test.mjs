// The phone stays answerable whatever its host does: a burst of events, a long absence, answers that take seconds.
import assert from 'node:assert/strict'
import test from 'node:test'
import { HEADROOM, hostOf, phoneStore, transcriptOf, until, wait } from './storeHarness.mjs'

/** A tap shows its effect within this long; a frame is 16 ms. */
const AT_ONCE_MS = 100 * HEADROOM
/** No stretch of work keeps a tap waiting longer. The work here takes up to 25 ms on a Mac. */
const LONGEST_TASK_MS = 50 * HEADROOM
const THREADS = 6

/** Threads at work with the first one open, and `next` to have the host record one more event in a thread. */
async function watching(t, allowed = async () => {}) {
  const threads = Array.from({ length: 30 }, (_, at) => ({
    id: `t${at}`,
    state: at < THREADS ? 'running' : 'idle',
    events: transcriptOf(at ? 200 : 1200),
  }))
  threads[0].events.push({
    seq: threads[0].events.length + 1,
    event: { kind: 'permission-request', requestId: 'allow-me', toolName: 'Bash', title: 'Run it', detail: 'ls' },
  })
  const host = hostOf(threads)
  const phone = await phoneStore(t, {
    answer: (method, args) => (method === 'agent.replyPermission' ? allowed() : host(method, args)),
  })
  await until(() => phone.store.threadReads.h === 'read', 'the list', 20_000)
  t.after(phone.store.watch('h', ['agent:event'], { 'agent:event': ['s-t0'] }))
  await phone.store.caughtUp('h', 's-t0')
  const chat = () => phone.store.chats.find((entry) => entry.taskId === 't0')
  const request = () => chat().items.find((item) => item.id === 'allow-me')
  await until(request, 'the request')
  const next = (thread, event) => {
    const seq = thread.events.push({ seq: thread.events.length + 1, event })
    return { sessionId: `s-${thread.id}`, seq, revision: seq, event }
  }
  return { phone, threads, chat, request, next }
}

async function allowAtOnce({ phone, chat, request }) {
  const from = performance.now()
  phone.store.decide(chat().id, 'allow-me', 'allow')
  await until(() => request().decision === 'allow', 'Allow', 2000)
  const took = performance.now() - from
  assert.ok(took < AT_ONCE_MS, `Allow took ${took.toFixed(0)} ms`)
}
const said = (w, words) => w.chat().items.some((item) => item.text?.includes(words))
/** Ends the turn: a working thread's newest words wait for what follows them. */
const done = { kind: 'result', isError: false, text: '', costUsd: null }
const smooth = (longest) => assert.ok(longest < LONGEST_TASK_MS, `one stretch of work took ${longest.toFixed(0)} ms`)

test('a burst of events leaves room for a tap between them', async (t) => {
  const w = await watching(t)
  const longest = await w.phone.longestTask(async () => {
    for (let at = 0; at < 1500; at++) {
      const event = { kind: 'text', text: `Burst ${at}` }
      w.phone.push('agent:event', w.next(w.threads[at % THREADS], event))
      if (at === 750) await allowAtOnce(w)
      if (at % 10 === 9) await new Promise((resolve) => setImmediate(resolve))
    }
    w.phone.push('agent:event', w.next(w.threads[0], done))
    await until(() => said(w, 'Burst 1494'), 'the last event')
  })
  smooth(longest)
})

test('catching up on a long absence leaves room for taps', async (t) => {
  const w = await watching(t)
  w.phone.app('background')
  for (const { event } of transcriptOf(1500)) w.next(w.threads[0], event)
  w.next(w.threads[0], { kind: 'text', text: 'Missed' })
  w.next(w.threads[0], done)
  await wait(20)
  const longest = await w.phone.longestTask(async () => {
    w.phone.app('active')
    await until(() => said(w, 'Missed'), 'what was missed')
  })
  smooth(longest)
})

test('a tap on a host that takes three seconds shows at once and stays until the host agreed', async (t) => {
  let answered = false
  const w = await watching(t, async () => {
    await wait(3000)
    // A host records the answer in the thread, then agrees.
    const event = { kind: 'request-resolved', requestId: 'allow-me', outcome: 'allow' }
    w.phone.push('agent:event', w.next(w.threads[0], event))
    answered = true
  })
  await allowAtOnce(w)
  while (!answered) {
    assert.equal(w.request().decision, 'allow')
    await wait(20)
  }
  await wait(100)
  assert.equal(w.request().decision, 'allow')
  assert.ok(!w.phone.store.error)
})
