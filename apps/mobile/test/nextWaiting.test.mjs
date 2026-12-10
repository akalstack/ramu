import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

// Shared modules import their siblings without an extension, as the app's bundler resolves them; Node needs `.ts`.
registerHooks({
  resolve: (specifier, context, next) =>
    specifier.startsWith('.') && !/\.\w+$/.test(specifier) && context.parentURL?.includes('/packages/shared/')
      ? next(`${specifier}.ts`, context)
      : next(specifier, context),
})
const { nextWaiting } = await import('@ramu/shared/needsYouOrder')
const { buildNeedsYou } = await import('../src/runtime/needsYou.ts')
const { triageItems } = await import('../src/runtime/needsYouItems.ts')
const { waitingOrder } = await import('../src/runtime/nextWaiting.ts')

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

const items = (input) =>
  triageItems({
    notices: {},
    host: null,
    held: [],
    stranded: [],
    ...input,
    model: buildNeedsYou({ now: NOW, ...input.model }),
  })

test('Next waiting steps through the threads Needs you lists, across hosts, in Waiting order and each once', () => {
  const failed = chat({ status: 'failed', taskId: 'broke' })
  const asking = chat({ status: 'needs-input', computerId: 'mini', taskId: 'ask' })
  const order = waitingOrder(
    items({
      model: {
        chats: [failed, asking],
        quiet: [
          {
            computerId: 'mini',
            item: { id: 'q', kind: 'mail', title: 'Reply', since: NOW - 4 * 86_400_000, taskId: 'ask' },
          },
        ],
      },
      held: [
        {
          host: 'mac',
          held: { taskId: 'kept', title: 'Held', projectId: 'p', reason: 'uncommitted', due: 'archive', at: NOW },
        },
      ],
      notices: {
        mac: [
          notice('reminder', { taskId: 'remind' }),
          notice('reminder'),
          notice('artifact', { artifactId: 'p', taskId: 'page' }),
        ],
      },
      stranded: [
        {
          copy: { taskId: 'away', hostId: 'gone', hostName: 'Gone', title: 'Stuck', running: true, recordedAt: NOW },
          hosts: ['mac'],
        },
      ],
    }),
  )
  // Decide (question, held, reminder), then Failed; the stranded thread, the page and the reminder with no thread are
  // left out, and the gone quiet item about the asking thread is not a second entry.
  assert.deepEqual(order, [
    { host: 'mini', taskId: 'ask' },
    { host: 'mac', taskId: 'kept' },
    { host: 'mac', taskId: 'remind' },
    { host: 'mac', taskId: 'broke' },
  ])
})

test('Next waiting shows only once the thread on screen no longer waits and another does', () => {
  const a = chat({ status: 'needs-input', taskId: 'a' })
  const b = chat({ status: 'needs-input', taskId: 'b' })
  const c = chat({ status: 'needs-input', taskId: 'c' })
  const before = waitingOrder(items({ model: { chats: [a, b, c] } }))
  const at = before.findIndex((entry) => entry.taskId === 'b')
  // Still waiting: no button.
  assert.equal(nextWaiting(before, { host: 'mac', taskId: 'b' }).waits, true)
  // Answered: Next is the one that moved into its place, and the count is the rest.
  const after = waitingOrder(items({ model: { chats: [a, { ...b, status: 'idle' }, c] } }))
  const step = nextWaiting(after, { host: 'mac', taskId: 'b' }, at)
  assert.equal(step.waits, false)
  assert.equal(step.others, 2)
  assert.deepEqual(step.next, before[at + 1])
  // Nothing else waits: no button.
  const none = waitingOrder(items({ model: { chats: [{ ...b, status: 'idle' }] } }))
  assert.deepEqual(none, [])
  assert.equal(nextWaiting(none, { host: 'mac', taskId: 'b' }).next, null)
})
