import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

// Runtime modules import their siblings without an extension, as the app's bundler resolves them.
registerHooks({
  resolve: (specifier, context, next) =>
    specifier.startsWith('.') && !/\.\w+$/.test(specifier) && !context.parentURL?.includes('/node_modules/')
      ? next(`${specifier}.ts`, context)
      : next(specifier, context),
})
const { replyFooters } = await import('../src/runtime/replyFooters.ts')

const user = (id, steered) => ({ kind: 'user', id, text: id, ...(steered ? { steered: true } : {}) })
const reply = (id) => ({ kind: 'text', id, text: id })
const row = (id, kind = 'memory') => ({ kind, id })
/** Each reply with a footer, by the row it stands under. */
const footers = (rows, running = false) =>
  Object.fromEntries([...replyFooters(rows, rows, running)].map(([under, { id }]) => [under, id]))

test("each finished turn's last reply gets its time and Copy", () => {
  assert.deepEqual(footers([user('u1'), reply('a'), reply('b'), user('u2'), reply('c')]), { b: 'b', c: 'c' })
})

test('a message sent into a running turn does not end it: the reply before it gets no footer', () => {
  const rows = [user('u1'), reply('step'), user('steer', true), reply('more')]
  assert.deepEqual(footers(rows, true), {})
  // Once the turn ends, only its last reply has one.
  assert.deepEqual(footers(rows), { more: 'more' })
})

test('they stand under all that belongs to the reply, and above the next message', () => {
  const rows = [user('u1'), reply('a'), row('used'), row('files', 'changes'), user('u2'), reply('b'), row('saved')]
  assert.deepEqual(footers(rows), { files: 'a', saved: 'b' })
  assert.deepEqual(footers([user('u1'), reply('a'), row('used'), user('steer', true)]), { used: 'a' })
})
