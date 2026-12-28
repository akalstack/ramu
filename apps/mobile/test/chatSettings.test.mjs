import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cardTask, chatRuns, chatSettings, knownProvider, shownChat } from '../src/runtime/chatSettings.ts'

const settings = (over = {}) => ({
  provider: 'claude-code',
  model: '',
  effort: null,
  access: 'full',
  autoFallback: true,
  ...over,
})
const antigravity = settings({ provider: 'antigravity', model: 'claude-sonnet-5-5', effort: 'high' })
const chat = (over = {}) => ({
  id: 'h:t',
  taskId: 't',
  computerId: 'h',
  sessionId: null,
  ...chatSettings(null),
  ...over,
})

test('a thread waiting for room reads as what it starts on, not as Claude', () => {
  const listed = chat(chatSettings(antigravity))
  assert.equal(listed.provider, 'antigravity')
  assert.equal(listed.model, 'claude-sonnet-5-5')
  assert.equal(listed.effort, 'high')
  assert.equal(knownProvider(listed), 'antigravity')
})

test('a thread nobody described yet names no provider anywhere', () => {
  const unknown = chat()
  assert.equal(unknown.settings, undefined)
  assert.equal(knownProvider(unknown), null)
  assert.deepEqual(cardTask(unknown), { mainSession: null })
})

test('the thread screen takes the parked start, fresher than the list, until its agent runs', () => {
  const listed = chat(chatSettings(settings({ provider: 'codex' })))
  const parked = { prompt: 'p', settings: antigravity, messages: [], waiting: { kind: 'room' } }
  assert.equal(shownChat(listed, parked, null).provider, 'antigravity')
  assert.equal(
    shownChat(chat(), null, { prompt: 'p', settings: antigravity, state: 'starting', at: 1 }).provider,
    'antigravity',
  )
  assert.equal(chatRuns(listed, parked), antigravity)
  const running = chat({ sessionId: 's', ...chatSettings(settings({ provider: 'codex' })) })
  assert.equal(shownChat(running, parked, null), running)
  assert.equal(chatRuns(running, parked).provider, 'codex')
})
