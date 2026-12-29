import assert from 'node:assert/strict'
import test from 'node:test'
import { hostOf, phoneStore, transcriptOf, until, wait } from './storeHarness.mjs'

const listed = (phone) => until(() => phone.store.threadReads.h === 'read', 'the list')
const open = (phone, id) => phone.store.watch('h', ['agent:event'], { 'agent:event': [`s-${id}`] })
const chat = (phone, id) => phone.store.chats.find((entry) => entry.taskId === id)
const said = (phone, id) => JSON.stringify(chat(phone, id)?.items ?? [])
const threadsOf = (count, events = 60) =>
  Array.from({ length: count }, (_, at) => ({ id: `t${at}`, events: transcriptOf(events) }))
const reply = (text) => ({ kind: 'text', text })
/** Adds to a thread on the host, as its agent does, and answers the push the phone gets when it is connected. */
const add = (thread, event) => {
  const seq = thread.events.length + 1
  thread.events.push({ seq, event })
  return { sessionId: `s-${thread.id}`, seq, revision: thread.events.length + (thread.edits ?? 0), event }
}
async function away(phone, work = () => {}) {
  phone.app('background')
  await work()
  await wait(5)
  const from = phone.calls.length
  phone.app('active')
  await until(() => phone.asked(from)['tasks.list'], 'the list to be asked for')
  await listed(phone)
  return from
}
/** What the phone keeps between runs: it saves a moment after the last change. */
async function savedCopy(phone) {
  const marks = (chats) => chats?.map((entry) => entry.readMark).join()
  await until(() => marks(phone.saved()?.chats) === marks(phone.store.chats), 'the saved copy')
  return phone.saved()
}

test('a start or a return reads only the threads that changed', async (t) => {
  const threads = threadsOf(12)
  const answer = hostOf(threads, { helpers: 50 })
  const first = await phoneStore(t, { answer })
  await listed(first)
  assert.equal(first.asked()['agent.tail'].times, 12, 'nothing is known yet, so each thread is read once')
  assert.equal(first.asked()['agent.all'], undefined, 'the list already names each session')

  const from = await away(first)
  assert.equal(first.asked(from)['agent.tail'], undefined, 'nothing changed')
  assert.equal(first.asked(from)['agent.goal'], undefined)

  const changedFrom = await away(first, () => add(threads[3], reply('While you were away')))
  assert.deepEqual(
    first.calls
      .slice(changedFrom)
      .filter((call) => call.method === 'agent.tail')
      .map((call) => call.args[0]),
    ['s-t3'],
  )
  assert.match(said(first, 't3'), /While you were away/)

  const profile = await savedCopy(first)
  await first.close()
  add(threads[5], reply('Said while the app was closed'))
  const second = await phoneStore(t, { answer, profile })
  await listed(second)
  assert.equal(second.asked()['agent.tail'].times, 1)
  assert.match(said(second, 't5'), /Said while the app was closed/)
  assert.ok(chat(second, 't7').items.length, 'a thread that was not read keeps its saved messages')
})

test('a changed message is read even when its thread has as many events as before', async (t) => {
  const threads = threadsOf(2)
  const phone = await phoneStore(t, { answer: hostOf(threads) })
  await listed(phone)
  const from = await away(phone, () => {
    threads[1].events = [...threads[1].events.slice(0, -1), { seq: 60, event: reply('Asked again') }]
    threads[1].movedAt = 99
  })
  assert.equal(phone.asked(from)['agent.tail'].times, 1)
  assert.match(said(phone, 't1'), /Asked again/)
})

test('opening a thread reads that thread alone, once, and does not wait for the host list', async (t) => {
  const threads = threadsOf(8, 900)
  const host = hostOf(threads)
  let holdList = false
  const phone = await phoneStore(t, {
    answer: (method, args) => (holdList && method === 'tasks.list' ? new Promise(() => {}) : host(method, args)),
  })
  await listed(phone)
  holdList = true
  void phone.store.refresh('h').catch(() => {})
  const from = phone.calls.length
  const close = open(phone, 't2')
  assert.equal(await phone.store.caughtUp('h', 's-t2'), null)
  const asked = phone.asked(from)
  assert.deepEqual(Object.keys(asked).sort(), ['agent.changes', 'projects.list', 'tasks.bindings', 'tasks.list'].sort())
  assert.equal(asked['agent.changes'].times, 1)
  await until(() => said(phone, 't2').includes('Step 5'), 'the whole transcript')

  // While the rest of the host is still being read, the open thread keeps up.
  phone.push('agent:event', add(threads[2], reply('Live while the list is slow')))
  await until(() => said(phone, 't2').includes('Live while the list is slow'), 'the live event', 1500)
  close()
})

test('what arrives while an opened thread is read is neither lost nor put back', async (t) => {
  const threads = threadsOf(2)
  const host = hostOf(threads)
  let release
  const phone = await phoneStore(t, {
    answer: async (method, args) => {
      const result = structuredClone(await host(method, args))
      if (method === 'agent.changes' && !release) await new Promise((resolve) => (release = resolve))
      return result
    },
  })
  await listed(phone)
  const close = open(phone, 't1')
  await until(() => release, 'the read to begin')
  phone.push('agent:event', add(threads[1], reply('Arrived during the read')))
  await wait(5)
  release()
  await phone.store.caughtUp('h', 's-t1')
  await until(() => said(phone, 't1').includes('Arrived during the read'), 'the event that arrived meanwhile')

  // A message changed during a read: the older answer must not bring the removed events back.
  release = undefined
  phone.store.rereadThread('h', 's-t1')
  await until(() => release, 'the second read to begin')
  const seq = threads[1].events.length
  threads[1].events.pop()
  phone.push('agent:rewound', { sessionId: 's-t1', seq })
  release()
  await phone.store.caughtUp('h', 's-t1')
  await wait(150)
  assert.doesNotMatch(said(phone, 't1'), /Arrived during the read/)
  close()
})

test('the open thread is read first after a return, and once', async (t) => {
  const threads = threadsOf(6)
  const phone = await phoneStore(t, { answer: hostOf(threads) })
  await listed(phone)
  const close = open(phone, 't4')
  await phone.store.caughtUp('h', 's-t4')
  const from = await away(phone, () => add(threads[4], reply('News for the open thread')))
  await until(() => said(phone, 't4').includes('News for the open thread'), 'the news')
  const calls = phone.calls.slice(from).map((call) => call.method)
  assert.equal(calls.filter((method) => method === 'agent.changes').length, 1)
  assert.ok(calls.indexOf('agent.changes') < calls.indexOf('tasks.list'))
  close()
})

test('a thread the list shows in another state is read, and one the person stopped is not read again', async (t) => {
  const threads = threadsOf(3)
  threads[1].state = 'running'
  threads[2].state = 'stopped'
  const phone = await phoneStore(t, { answer: hostOf(threads) })
  await listed(phone)
  assert.equal(chat(phone, 't1').executionState, 'running')
  const from = await away(phone, () => (threads[1].state = 'idle'))
  assert.equal(chat(phone, 't1').executionState, 'idle')
  assert.deepEqual(
    phone.calls
      .slice(from)
      .filter((call) => call.method === 'agent.tail')
      .map((call) => call.args[0]),
    ['s-t1'],
  )
})

test('a host that does not name each session in its list is read as before', async (t) => {
  const threads = threadsOf(4)
  const phone = await phoneStore(t, { answer: hostOf(threads, { older: true }) })
  await listed(phone)
  assert.equal(phone.asked()['agent.all'].times, 1)
  const from = await away(phone, () => add(threads[2], reply('From an older host')))
  assert.equal(phone.asked(from)['agent.tail'].times, 4)
  assert.match(said(phone, 't2'), /From an older host/)
  const close = open(phone, 't0')
  assert.equal(await phone.store.caughtUp('h', 's-t0'), null)
  close()
})

test('an open thread whose reply was left out reads it when the row after it arrives', async (t) => {
  const threads = threadsOf(2)
  const phone = await phoneStore(t, { answer: hostOf(threads) })
  await listed(phone)
  const close = open(phone, 't1')
  await phone.store.caughtUp('h', 's-t1')
  const from = phone.calls.length
  add(threads[1], reply('Never sent to the phone'))
  phone.push('agent:event', add(threads[1], reply('Sent after it')))
  await until(() => said(phone, 't1').includes('Never sent to the phone'), 'the missing reply')
  assert.match(said(phone, 't1'), /Sent after it/)
  phone.push('agent:event', add(threads[1], reply('In turn')))
  await wait(700)
  assert.equal(phone.asked(from)['agent.changes'].times, 1, 'a row in turn reads nothing')
  close()
})

/** A thread whose last turn is longer than the last rows a host sends first, so those are only its work. */
const longTurn = (id) => {
  const events = transcriptOf(900)
  for (const row of events)
    if (row.seq > 441)
      row.event = { kind: 'tool-use', toolUseId: `u${row.seq}`, name: 'Bash', summary: 'ls', input: 'ls' }
  events[440].event = { kind: 'user', text: 'The long task', at: 1_790_000_000_000, messageId: 'long' }
  events[899].event = { kind: 'text', text: 'The long task is done' }
  return { id, events }
}
const isWhole = (phone, id) =>
  ['Question 0.', 'The long task"', 'The long task is done'].every((text) => said(phone, id).includes(text)) &&
  phone.store.transcriptRead('h', `s-${id}`)
const whole = (phone, id) => until(() => isWhole(phone, id), 'its first message, its last one and its reply', 2000)
/** A host whose answers to `method` wait until `release`, as they were when asked. */
const holding = (threads, method, only = () => true) => {
  const host = hostOf(threads)
  const held = []
  return {
    held,
    release: () => held.splice(0).forEach((go) => go()),
    /** Lets every answer through until `done`. */
    async let(done) {
      const timer = setInterval(() => this.release(), 1)
      await done.finally(() => clearInterval(timer))
    },
    answer: async (asked, args) => {
      const result = structuredClone(await host(asked, args))
      if (asked === method && only(args)) await new Promise((resolve) => held.push(resolve))
      return result
    },
  }
}

test('opened during a start, a thread keeps all it read when the last rows the start asked for come later', async (t) => {
  const threads = [longTurn('t0'), ...threadsOf(3).slice(1)]
  const host = holding(threads, 'agent.tail', ([session]) => session === 's-t0')
  // The phone knows the thread from before, without its rows, as after a cold start from a notification.
  const first = await phoneStore(t, { answer: hostOf(threads) })
  await listed(first)
  const saved = await savedCopy(first)
  await first.close()
  const profile = { ...saved, chats: saved.chats.map((entry) => ({ ...entry, items: [], readMark: undefined })) }
  const phone = await phoneStore(t, { answer: host.answer, profile })
  await until(() => host.held.length, 'the last rows to be asked for')
  assert.equal(phone.store.transcriptRead('h', 's-t0'), false)
  const close = open(phone, 't0')
  assert.equal(await phone.store.caughtUp('h', 's-t0'), null)
  await whole(phone, 't0')
  host.release()
  await listed(phone)
  await wait(150)
  assert.ok(isWhole(phone, 't0'), 'still whole')
  close()
})

test('opened while the rest of its host is still read, a thread keeps all it read when the list lands', async (t) => {
  const threads = [longTurn('t0'), ...threadsOf(3).slice(1)]
  const first = await phoneStore(t, { answer: hostOf(threads) })
  await listed(first)
  const saved = await savedCopy(first)
  await first.close()
  const profile = { ...saved, chats: saved.chats.map((entry) => ({ ...entry, items: [], readMark: undefined })) }
  const host = holding(threads, 'agent.tail', ([session]) => session === 's-t2')
  const phone = await phoneStore(t, { answer: host.answer, profile })
  await until(() => host.held.length, 'another thread to be slow')
  await wait(10)
  const close = open(phone, 't0')
  assert.equal(await phone.store.caughtUp('h', 's-t0'), null)
  await whole(phone, 't0')
  host.release()
  await listed(phone)
  await wait(150)
  assert.ok(isWhole(phone, 't0'), 'still whole')

  // What streams afterwards adds to it.
  phone.push('agent:event', add(threads[0], reply('And one more thing')))
  await until(() => said(phone, 't0').includes('And one more thing'), 'the live event')
  await whole(phone, 't0')
  close()
})

test('the last rows alone do not count as read, and a failed or dropped read of the rest is made again', async (t) => {
  const threads = [longTurn('t0'), ...threadsOf(2).slice(1)]
  const host = hostOf(threads)
  let broken = true
  const phone = await phoneStore(t, {
    answer: (method, args) => {
      if (method === 'agent.changes' && broken) throw new Error('The host took too long')
      return host(method, args)
    },
  })
  await listed(phone)
  assert.ok(chat(phone, 't0').items.length, 'its last rows')
  const close = open(phone, 't0')
  assert.match(await phone.store.caughtUp('h', 's-t0'), /took too long/)
  assert.equal(phone.store.transcriptRead('h', 's-t0'), false)
  // A row written now does not make it whole.
  phone.push('agent:event', add(threads[0], reply('Written meanwhile')))
  await wait(10)
  assert.equal(phone.store.transcriptRead('h', 's-t0'), false)
  broken = false
  await phone.store.refresh('h')
  await until(() => phone.store.transcriptRead('h', 's-t0'), 'the thread to be read again')
  await whole(phone, 't0')
  assert.match(said(phone, 't0'), /Written meanwhile/)
  close()
})

test('a request asked for as its thread opens does not put its last rows in place of the whole thread', async (t) => {
  const threads = [longTurn('t0'), ...threadsOf(2).slice(1)]
  const host = holding(threads, 'agent.tail')
  const phone = await phoneStore(t, { answer: host.answer })
  const chats = () => phone.store.chats.find((entry) => entry.taskId === 't0')
  await until(() => host.held.length, 'the start to ask')
  await host.let(listed(phone))
  const asked = phone.store.loadRequests(chats().id)
  await until(() => host.held.length, 'the last rows to be asked for')
  const close = open(phone, 't0')
  await phone.store.caughtUp('h', 's-t0')
  await whole(phone, 't0')
  await host.let(asked)
  await wait(150)
  assert.ok(isWhole(phone, 't0'), 'still whole')
  close()
})

test('coming back after long away with another long turn shows all of it', async (t) => {
  const threads = [longTurn('t0'), ...threadsOf(2).slice(1)]
  const phone = await phoneStore(t, { answer: hostOf(threads) })
  await listed(phone)
  const close = open(phone, 't0')
  await phone.store.caughtUp('h', 's-t0')
  await away(phone, () => {
    add(threads[0], { kind: 'user', text: 'Asked meanwhile', at: 1_790_000_900_000, messageId: 'later' })
    for (let at = 0; at < 400; at++) add(threads[0], reply(`Part ${at}`))
  })
  await until(() => said(phone, 't0').includes('Part 399'), 'what it missed')
  await whole(phone, 't0')
  assert.match(said(phone, 't0'), /Asked meanwhile/)
  close()
})
