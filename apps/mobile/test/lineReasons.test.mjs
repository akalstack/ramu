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
const { lineReasons } = await import('../src/runtime/lineReasons.ts')
const { waitingRoute, pullRequestRoute } = await import('../src/runtime/splitLayout.ts')

const chat = (over = {}) => ({
  id: 'c',
  taskId: 't',
  computerId: 'mac',
  status: 'needs-input',
  lastActiveAt: 1,
  sessionId: 's',
  ...over,
})
const question = {
  kind: 'row',
  place: 'questions',
  row: { kind: 'blocker', blocker: { kind: 'question', count: 1 }, chat: chat() },
}
const held = {
  kind: 'held',
  place: 'held',
  host: 'mac',
  held: { taskId: 't', title: 'T', projectId: 'p', reason: 'unpushed', due: 'archive', at: 1 },
}
const reminder = {
  kind: 'notice',
  place: 'reminders',
  host: 'mac',
  notice: { id: 'reminder:r', kind: 'reminder', title: 'Water', body: '', at: 1, taskId: 't', routineId: 'r' },
}
const kinds = (over) =>
  lineReasons({ items: [], host: 'mac', taskId: 't', asked: false, failed: null, ...over }).map(({ kind }) => kind)

test('the line says everything its own thread needs, most urgent first', () => {
  assert.deepEqual(kinds({ items: [reminder, held, question] })[0], 'request')
  assert.deepEqual(kinds({ items: [reminder, held, question] }).sort(), ['held', 'reminder', 'request'])
  // The same thread id on another host is another thread.
  assert.deepEqual(kinds({ items: [reminder, held, question], host: 'mini' }), [])
  // Settled on another device: its item is gone, and so is the line.
  assert.deepEqual(kinds({ items: [] }), [])
})

test('the line leaves a request to its own chip', () => {
  assert.deepEqual(kinds({ items: [question, held], asked: true }), ['held'])
})

test('a failure stays said after opening the thread took it off the count, and is said once', () => {
  const failed = chat({ status: 'failed', failure: 'Out of credit' })
  assert.deepEqual(kinds({ failed }), ['failure'])
  const row = { kind: 'row', place: 'failed', row: { kind: 'failure', chat: failed } }
  assert.deepEqual(kinds({ items: [row], failed }), ['failure'])
})

test('Next opens a thread at what waits there', () => {
  const at = (reason) => waitingRoute('c', 'threads', reason).params
  const request = (kind) => ({ kind: 'request', blocker: { kind, count: 1 }, sessionId: 's' })
  assert.deepEqual(at(request('approval')), { id: 'c', approve: '1' })
  assert.deepEqual(at(request('question')), { id: 'c', asks: '1' })
  assert.deepEqual(at(request('connector')), { id: 'c', asks: '1' })
  assert.deepEqual(at({ kind: 'failure', sessionId: 's' }), { id: 'c' })
  assert.deepEqual(waitingRoute('c', 'needs-you', undefined).params, { id: 'c', from: 'needs-you' })
  assert.deepEqual(pullRequestRoute('c', { repoId: 'r', url: 'u', state: 'closed' }).params, {
    id: 'c',
    repoId: 'r',
    url: 'u',
  })
})

test('leaves an error to its card when the card has the step that goes on', () => {
  const said = (failure) =>
    lineReasons({
      items: [],
      host: 'mac',
      taskId: 't',
      asked: false,
      failed: chat({ status: 'failed', failure }),
    }).map(({ kind }) => kind)
  assert.deepEqual(said('The folder this thread works in is gone: /work/shop.'), [])
  assert.deepEqual(said('429 Too many requests'), ['failure'])
})
