import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildNeedsYou, startOfDay } from '../src/runtime/needsYou.ts'

const NOW = new Date(2026, 9, 17, 15, 0, 0).getTime()
const DAY = 86_400_000
let n = 0
const chat = (over = {}) => ({
  id: `c${++n}`,
  taskId: `t${n}`,
  computerId: 'pc',
  status: 'idle',
  lastActiveAt: NOW - 1000,
  sessionId: `s${n}`,
  ...over,
})
const build = (input) => buildNeedsYou({ now: NOW, ...input })

test('needs-you counts each waiting thread once and ignores archived and outbox threads', () => {
  const model = build({
    chats: [
      chat({ status: 'needs-input' }),
      chat({ status: 'needs-input', pending: true }),
      chat({ status: 'archived' }),
      chat({ status: 'running' }),
    ],
  })
  assert.equal(model.waiting.length, 1)
  assert.equal(model.running.length, 1)
  assert.equal(model.needsYou, 1)
})

test('completed lists only finished threads from the last 7 days, grouped by day', () => {
  const today = startOfDay(NOW)
  const model = build({
    chats: [
      chat({ status: 'ready-for-review', lastActiveAt: today + 1000 }),
      chat({ status: 'idle', lastActiveAt: today - 1000 }),
      chat({ status: 'idle', lastActiveAt: today - 3 * DAY }),
      chat({ status: 'idle', lastActiveAt: today - 8 * DAY }),
      chat({ status: 'idle', sessionId: null }),
      chat({ status: 'failed' }),
    ],
  })
  // Failed threads count as finished too, so they are not lost between Needs you and Running.
  assert.equal(model.completed.length, 4)
  assert.deepEqual(
    model.days.map((d) => [d.label, d.items.length]),
    [
      ['today', 2],
      ['yesterday', 1],
      ['earlier', 1],
    ],
  )
})

test('Needs you with nothing in it is empty', () => {
  assert.equal(build({ chats: [] }).empty, true)
  assert.equal(build({ chats: [chat({ status: 'running' })] }).empty, false)
})
