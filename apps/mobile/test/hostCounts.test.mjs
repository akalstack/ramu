import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildNeedsYou } from '@ramu/shared/needsYou'
import { appModule } from './tsModule.mjs'

const { counts } = appModule('runtime/hostCounts')

const asked = { count: 1, approvals: 0, connectors: 0, requests: [] }
const chat = (id, rest) => ({
  id,
  taskId: id,
  computerId: 'mac',
  status: 'idle',
  lastActiveAt: 1,
  sessionId: id,
  ...rest,
})

test('a host counts what works, what waits and what Needs you lists apart', () => {
  const chats = [
    chat('asks', { status: 'needs-input', inputSummary: asked }),
    chat('asks while it works', { status: 'running', inputSummary: asked }),
    chat('turn limit', { goal: { status: 'turn-limit' } }),
    chat('works', { status: 'running' }),
    chat('at a limit', { waitingUntil: 5 }),
    chat('done', { status: 'needs-input', inputSummary: asked, doneAt: 1 }),
    chat('archived', { status: 'archived', inputSummary: asked }),
    chat('elsewhere', { status: 'needs-input', computerId: 'mini' }),
  ]
  assert.deepEqual(counts(chats, 'mac'), { running: 1, waiting: 1, needsYou: 3 })
  assert.equal(buildNeedsYou({ chats, computerId: 'mac' }).waiting.length, 3)
})
