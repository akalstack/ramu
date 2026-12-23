import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chatScreenFields, sameFields } from '../src/runtime/storeFields.ts'

// The thread screen reads a few fields of the store for its own thread and host, and is drawn again only when one of
// them, or the thread itself, changes. These count the screen's draws for store updates it sees every second.

const chat = (id, host, patch = {}) => ({ id, computerId: host, taskId: `t-${id}`, sessionId: `s-${id}`, ...patch })
const base = () => {
  const open = chat('a', 'h1')
  return {
    language: 'en',
    computers: [
      { id: 'h1', status: 'online' },
      { id: 'h2', status: 'online' },
    ],
    outbox: [],
    appPreferences: { h1: {}, h2: {} },
    notices: {},
    catalogs: { h1: [], h2: [] },
    usage: { h1: [], h2: [] },
    projects: [],
    syncing: new Set(),
    suspended: new Set(),
    drafts: {},
    chats: [open, chat('b', 'h2')],
    mayUse: () => true,
  }
}

/** How often the screen of thread `a` draws over a run of store updates, as `useStoreFields` and `useChat` read it. */
function draws(updates) {
  let store = base()
  const read = (s) => {
    const open = s.chats.find((c) => c.id === 'a')
    return { open, fields: chatScreenFields(s, open, 'h1:chat:t-a:terminal') }
  }
  let shown = read(store)
  let count = 0
  for (const update of updates) {
    store = update(store)
    const next = read(store)
    if (next.open !== shown.open || !sameFields(shown.fields, next.fields)) count++
    shown = next.open === shown.open && sameFields(shown.fields, next.fields) ? shown : next
  }
  return count
}

const typing = (text) => (s) => ({ ...s, drafts: { ...s.drafts, 'h1:chat:t-a': text } })
const otherStreams = (n) => (s) => ({
  ...s,
  chats: s.chats.map((c) => (c.id === 'b' ? { ...c, preview: `step ${n}` } : c)),
})

test('typing in the message box, a command included, does not draw the thread screen again', () => {
  assert.equal(draws(['h', 'he', 'hel', 'hell', 'hello', '/', '/c', '/co'].map(typing)), 0)
})

test('another thread streaming, or another host’s usage and models, leave the thread screen as drawn', () => {
  assert.equal(draws([1, 2, 3, 4, 5].map(otherStreams)), 0)
  assert.equal(
    draws([
      (s) => ({ ...s, usage: { ...s.usage, h2: [{ percent: 10 }] } }),
      (s) => ({ ...s, catalogs: { ...s.catalogs, h2: [{ models: [] }] } }),
      (s) => ({ ...s, notices: { ...s.notices, h2: [{ sessionId: 'x' }] } }),
      (s) => ({ ...s, drafts: { ...s.drafts, 'h2:chat:t-b': 'elsewhere' } }),
    ]),
    0,
  )
})

test('its own thread streaming, its host reconnecting and a send draw it once each', () => {
  const streams = (n) => (s) => ({
    ...s,
    chats: s.chats.map((c) => (c.id === 'a' ? { ...c, preview: `step ${n}` } : c)),
  })
  assert.equal(draws([1, 2, 3].map(streams)), 3)
  assert.equal(
    draws([(s) => ({ ...s, computers: s.computers.map((c) => (c.id === 'h1' ? { ...c, status: 'offline' } : c)) })]),
    1,
  )
  assert.equal(draws([(s) => ({ ...s, outbox: [{ id: 'o', chatId: 'a', text: 'next' }] })]), 1)
})

test('the screen learns its host was left behind in the background, and that it caught up', () => {
  const away = (s) => ({ ...s, suspended: new Set(['h1']) })
  const back = (s) => ({ ...s, suspended: new Set() })
  assert.equal(draws([away, back]), 2)
  assert.equal(draws([(s) => ({ ...s, suspended: new Set(['h2']) })]), 0)
})
