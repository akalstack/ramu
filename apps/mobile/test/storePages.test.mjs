import assert from 'node:assert/strict'
import test from 'node:test'
import { hostOf, phoneStore, transcriptOf, until, wait } from './storeHarness.mjs'

const listed = (phone) => until(() => phone.store.threadReads.h === 'read', 'the list')
const chat = (phone) => phone.store.chats.find((entry) => entry.taskId === 't0')
const said = (phone) => JSON.stringify(chat(phone)?.items ?? [])
const ids = (phone) => chat(phone).items.map((item) => item.id)
const add = (thread, event) => {
  const seq = thread.events.length + 1
  thread.events.push({ seq, event })
  return { sessionId: `s-${thread.id}`, seq, revision: seq, event }
}
/** The rows a read brought are drawn a moment after it. */
const drawn = () => wait(60)
const open = async (phone) => {
  const close = phone.store.watch('h', ['agent:event'], { 'agent:event': ['s-t0'] })
  assert.equal(await phone.store.caughtUp('h', 's-t0'), null)
  await drawn()
  return close
}
const long = (count = 4000) => ({ id: 't0', events: transcriptOf(count) })
const rowsOf = (result) => result.events.length
/** What a phone keeps between runs. */
async function closed(phone) {
  await until(() => JSON.stringify(phone.saved()?.chats?.[0]?.items) === said(phone), 'the saved copy')
  const profile = phone.saved()
  await phone.close()
  return profile
}

test('a long thread opens on its newest turns in one small answer, and gives the older ones when asked', async (t) => {
  const phone = await phoneStore(t, { answer: hostOf([long()]) })
  await listed(phone)
  const from = phone.calls.length
  const close = await open(phone)
  assert.deepEqual([phone.asked(from)['agent.page'].times, phone.asked(from)['agent.changes']], [1, undefined])
  assert.match(said(phone), /Step 3996/)
  assert.doesNotMatch(said(phone), /Question 0\./)
  assert.equal(phone.store.earlierLeft('h', 's-t0'), true)

  const before = ids(phone)
  await phone.store.readEarlier('h', 's-t0')
  await drawn()
  assert.ok(ids(phone).length > before.length)
  assert.deepEqual(ids(phone).slice(-before.length), before, 'what was on screen keeps its rows, under their names')

  // Two at once, as a search and the end of the list, are one way back.
  await Promise.all([phone.store.readEarlier('h', 's-t0', 'all'), phone.store.readEarlier('h', 's-t0', 'all')])
  await drawn()
  assert.match(said(phone), /Question 0\./)
  assert.equal(phone.store.earlierLeft('h', 's-t0'), false)
  assert.equal(new Set(ids(phone)).size, ids(phone).length, 'no row is there twice')
  const events = phone.store.eventsOf('h', 's-t0')
  assert.equal(events.length, 4000)
  close()
})

test('reopening after the app was closed reads only what changed, from the page it kept', async (t) => {
  const thread = long()
  const pages = new Map()
  const first = await phoneStore(t, { answer: hostOf([thread]), pages })
  await listed(first)
  ;(await open(first))()
  await until(() => pages.has('h:s-t0'), 'the saved page')
  const { position, rows } = pages.get('h:s-t0')
  assert.equal(rows[0].seq, position.from)
  assert.ok(rows.length <= 600)
  const profile = await closed(first)
  add(thread, { kind: 'text', text: 'Said while it was closed' })

  const read = []
  const host = hostOf([thread])
  const second = await phoneStore(t, {
    pages,
    profile,
    answer: async (method, args) => {
      const result = await host(method, args)
      if (method === 'agent.page') read.push(rowsOf(result))
      return result
    },
  })
  await listed(second)
  const close = await open(second)
  assert.deepEqual(read, [1])
  assert.match(said(second), /Said while it was closed/)
  assert.match(said(second), /Step 3996/)
  close()
})

test('a kept page whose turns were replaced, or of a deleted thread, is let go', async (t) => {
  const thread = long(400)
  const pages = new Map([['h:s-gone', { version: 1, position: {}, rows: [] }]])
  const first = await phoneStore(t, { answer: hostOf([thread]), pages })
  await listed(first)
  ;(await open(first))()
  await until(() => pages.has('h:s-t0'), 'the saved page')
  assert.equal(pages.has('h:s-gone'), false)
  const profile = await closed(first)
  // Another conversation under the same numbers, longer than what the phone holds.
  thread.events = Array.from({ length: 500 }, (_, at) => ({
    seq: at + 1,
    event:
      at % 10 ? { kind: 'text', text: `New ${at}` } : { kind: 'user', text: `Asked ${at}`, at, messageId: `n${at}` },
  }))
  const second = await phoneStore(t, { answer: hostOf([thread]), profile, pages })
  await listed(second)
  const close = await open(second)
  assert.match(said(second), /New 499/)
  assert.doesNotMatch(said(second), /Step/, 'nothing of the old conversation stays above the new one')
  close()
})

test('older turns read offline stay above the page that comes when the host is back', async (t) => {
  const thread = long()
  const pages = new Map()
  const first = await phoneStore(t, { answer: hostOf([thread]), pages })
  await listed(first)
  const leave = await open(first)
  await first.store.readEarlier('h', 's-t0', 'all')
  await drawn()
  leave()
  await until(() => pages.has('h:s-t0'), 'the saved page')
  const profile = await closed(first)
  assert.match(JSON.stringify(profile.chats), /Question 0\./)
  add(thread, { kind: 'text', text: 'And more' })
  const second = await phoneStore(t, { answer: hostOf([thread]), profile, pages })
  const close = await open(second)
  await until(() => said(second).includes('And more'), 'the news')
  assert.match(said(second), /Question 0\./)
  assert.equal(new Set(ids(second)).size, ids(second).length)
  close()
})

test('a question older than the page is there to answer', async (t) => {
  const thread = long()
  thread.events[10].event = { kind: 'question', requestId: 'old', questions: [{ question: 'Which?', options: [] }] }
  thread.apart = [thread.events[10]]
  const phone = await phoneStore(t, { answer: hostOf([thread]) })
  await listed(phone)
  assert.equal(await phone.store.loadRequests(chat(phone).id), true)
  await drawn()
  assert.ok(chat(phone).items.some((item) => item.id === 'old'))
  // Its answer reaches it, though its row is not in the page.
  phone.push('agent:event', add(thread, { kind: 'request-resolved', requestId: 'old', outcome: 'answered' }))
  await until(() => chat(phone).items.find((item) => item.id === 'old')?.outcome === 'answered', 'the answer')
})

test('what is written while older turns are read, or in them, is not lost', async (t) => {
  const thread = long()
  const host = hostOf([thread])
  let release
  let hold = false
  const phone = await phoneStore(t, {
    answer: async (method, args) => {
      const result = structuredClone(await host(method, args))
      if (hold && method === 'agent.page') await new Promise((resolve) => (release = resolve))
      return result
    },
  })
  await listed(phone)
  const close = await open(phone)
  hold = true
  const reading = phone.store.readEarlier('h', 's-t0')
  await until(() => release, 'the read to begin')
  const first = Number(
    ids(phone)
      .find((id) => /^event-\d+$/.test(id))
      .slice(6),
  )
  phone.push('agent:event', add(thread, { kind: 'text', text: 'Live meanwhile' }))
  phone.push('agent:event', {
    sessionId: 's-t0',
    seq: first - 20,
    revision: 4100,
    event: { kind: 'text', text: 'Rewritten meanwhile' },
  })
  await wait(5)
  hold = false
  release()
  await reading
  await drawn()
  assert.match(said(phone), /Live meanwhile/)
  assert.match(JSON.stringify(phone.store.eventsOf('h', 's-t0')), /Rewritten meanwhile/)
  close()
})

test('turns removed while a page is held are gone, and the thread goes on from what is left', async (t) => {
  const thread = long()
  const phone = await phoneStore(t, { answer: hostOf([thread]) })
  await listed(phone)
  const close = await open(phone)
  thread.events.length = 2000
  phone.push('agent:rewound', { sessionId: 's-t0', seq: 2001 })
  await until(() => said(phone).includes('Step 1999') || said(phone).includes('Step 1996'), 'the turns that are left')
  assert.doesNotMatch(said(phone), /Step 3996/)
  close()
})

test('a host from before pages still gives the whole thread, and nothing is kept of it as a page', async (t) => {
  const pages = new Map()
  const phone = await phoneStore(t, { answer: hostOf([long(900)], { pages: false }), pages })
  await listed(phone)
  const from = phone.calls.length
  const close = await open(phone)
  assert.match(said(phone), /Question 0\./)
  assert.equal(phone.store.earlierLeft('h', 's-t0'), false)
  assert.equal(phone.asked(from)['agent.changes'].times, 1)
  close()
  await wait(50)
  assert.equal(pages.size, 0)
})

test('a tap starts the read its screen then shares, and what came before the stream is read after it', async (t) => {
  const thread = long(400)
  const host = hostOf([thread])
  let release
  const gate = new Promise((resolve) => (release = resolve))
  const read = []
  const phone = await phoneStore(t, {
    answer: async (method, args) => {
      const result = await host(method, args)
      if (method === 'agent.page') {
        read.push(rowsOf(result))
        if (read.length === 1) await gate
      }
      return result
    },
  })
  await listed(phone)
  phone.store.openingThread(chat(phone).id)
  await until(() => read.length === 1, 'the read at the tap')
  add(thread, { kind: 'text', text: 'Said before the stream' })
  const close = phone.store.watch('h', ['agent:event'], { 'agent:event': ['s-t0'] })
  assert.equal(read.length, 1)
  release()
  await until(() => said(phone).includes('Said before the stream'), 'the rest')
  assert.deepEqual(read.slice(1), [1])
  close()
})
