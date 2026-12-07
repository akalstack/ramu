import { test } from 'node:test'
import assert from 'node:assert/strict'
import { needsYouItemCount } from '../src/runtime/needsYouItems.ts'
import { buildNeedsYou } from '../src/runtime/needsYou.ts'

const NOW = new Date(2026, 9, 17, 15, 0, 0).getTime()
let n = 0
const chat = (over = {}) => ({
  id: `c${++n}`,
  taskId: `t${n}`,
  computerId: 'mac',
  status: 'idle',
  lastActiveAt: NOW - 1000,
  sessionId: `s${n}`,
  ...over,
})
const notice = (kind, over = {}) => ({ id: `n${++n}`, kind, title: kind, body: '', at: NOW, ...over })
const quietItem = (over = {}) => ({ id: `q${++n}`, kind: 'mail', title: 'Reply', since: NOW - 4 * 86_400_000, ...over })

test('Needs you counts thread rows, held and stranded threads, live apps down, pinned pages, reminders and gone quiet items once each', () => {
  const model = buildNeedsYou({
    now: NOW,
    chats: [chat({ status: 'needs-input' }), chat({ status: 'failed' }), chat({ status: 'running' })],
    quiet: [{ computerId: 'mac', item: quietItem() }],
  })
  const notices = {
    mac: [notice('incident'), notice('reminder'), notice('brief'), notice('pull-request')],
    mini: [notice('reminder'), notice('artifact', { artifactId: 'p1' })],
  }
  // One waiting, one failed, two held, one stranded, one incident, one pinned page, two reminders and one gone quiet
  // item; the brief and other notices are not counted.
  assert.equal(needsYouItemCount({ model, notices, host: null, held: 2, stranded: 1 }), 10)
})

test('A host picked on the screen counts only its own notices', () => {
  const model = buildNeedsYou({ now: NOW, chats: [] })
  const notices = { mac: [notice('reminder'), notice('incident')], mini: [notice('reminder')] }
  assert.equal(needsYouItemCount({ model, notices, host: 'mini', held: 0, stranded: 0 }), 1)
  assert.equal(needsYouItemCount({ model, notices: {}, host: null, held: 0, stranded: 0 }), 0)
})
