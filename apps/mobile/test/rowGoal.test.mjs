import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { rowGoal } = appModule('runtime/rowGoal')
const { statusKind, threadStatus } = appModule('../../../packages/shared/src/chat/threadStatus')

const between = { status: 'idle', executionState: 'idle', lastActiveAt: 1 }

test('a thread between a goal’s turns reads Running from the host’s goal summary, as on the desktop', () => {
  const chat = { ...between, goalState: { status: 'active', objective: 'Ship it' }, goal: null }
  const status = threadStatus(chat, true, rowGoal(chat))
  assert.equal(status.kind, 'goal')
  assert.equal(statusKind(status), 'running')
  // Read from the thread's own (missing) goal it finished instead: a green check beside a running timer.
  assert.equal(statusKind(threadStatus(chat, true, null)), 'done')
})

test('without a summary the thread’s own goal is read, its pending claim as verifying', () => {
  assert.equal(rowGoal({}), null)
  const goal = { status: 'active', objective: 'x', claim: { at: 1 } }
  assert.deepEqual(rowGoal({ goal }), { ...goal, verifying: true })
  const summary = { status: 'blocked', objective: 'x' }
  assert.equal(rowGoal({ goalState: summary, goal }), summary)
})

test('thread rows draw no agent marks, as the desktop’s thread list draws none', async () => {
  const { readFileSync } = await import('node:fs')
  const row = readFileSync(new URL('../src/components/ChatRow.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(row, /AgentStack|providerStack|markXml/)
})
