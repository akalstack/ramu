import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { hasMoreMessageActions, messageActionEntries } from '../../../packages/shared/src/chat/messageActions.ts'

const labels = (entries) => entries.map((entry) => entry.label)

test('assistant reply in a thread offers desktop-matching actions', () => {
  const entries = messageActionEntries(
    { text: 'Here is the fix.', from: 'assistant', seq: 12 },
    { hasSession: true, canFork: true },
  )
  assert.deepEqual(labels(entries), [
    'Copy',
    'Quote in your message',
    'Ask a side question about this message',
    'Quote in new thread',
    'Fork from here',
  ])
  assert.equal(
    hasMoreMessageActions({ text: 'Here is the fix.', from: 'assistant', seq: 12 }, { hasSession: true }),
    true,
  )
})

test('assistant reply in a chat uses chat wording and Start a thread from this', () => {
  const entries = messageActionEntries(
    { text: 'Let us try that.', from: 'assistant', seq: 8 },
    { hasSession: true, inChat: true, canStartThread: true, canFork: true },
  )
  assert.deepEqual(labels(entries), [
    'Copy',
    'Quote in your message',
    'Ask a side question about this message',
    'Quote in new project',
    'Start a thread from this',
  ])
})

test('user message offers edit and undo when online with a sequence number', () => {
  const entries = messageActionEntries({ text: 'Fix the footer', from: 'user', seq: 5 }, { hasSession: true })
  assert.deepEqual(labels(entries), [
    'Copy',
    'Quote in your message',
    'Ask a side question about this message',
    'Quote in new thread',
    'Change message',
    'Undo file changes from here',
  ])
})

test('user message via a chat app hides Change message', () => {
  const entries = messageActionEntries(
    { text: 'From WhatsApp', from: 'user', seq: 5, via: 'WhatsApp' },
    { hasSession: true },
  )
  assert.equal(
    entries.some((entry) => entry.kind === 'edit'),
    false,
  )
  assert.equal(
    entries.some((entry) => entry.kind === 'undo'),
    true,
  )
})

test('readOnly viewer hides mutating actions', () => {
  const entries = messageActionEntries(
    { text: 'Reply', from: 'assistant', seq: 12 },
    { readOnly: true, hasSession: true, canFork: true },
  )
  assert.deepEqual(labels(entries), ['Copy', 'Quote in new thread'])
})

test('offline host or missing session hides host-dependent actions', () => {
  const offlineEntries = messageActionEntries(
    { text: 'Reply', from: 'assistant', seq: 12 },
    { offline: true, hasSession: true, canFork: true },
  )
  assert.deepEqual(labels(offlineEntries), ['Copy', 'Quote in your message', 'Quote in new thread'])

  const noSessionEntries = messageActionEntries({ text: 'User', from: 'user', seq: 4 }, { hasSession: false })
  assert.deepEqual(labels(noSessionEntries), ['Copy', 'Quote in your message', 'Quote in new thread'])
})

test('old or streaming transcript without seq hides sequence-dependent actions', () => {
  const assistantEntries = messageActionEntries(
    { text: 'Old reply', from: 'assistant' },
    { hasSession: true, canFork: true, canStartThread: true },
  )
  assert.deepEqual(labels(assistantEntries), [
    'Copy',
    'Quote in your message',
    'Ask a side question about this message',
    'Quote in new thread',
  ])

  const userEntries = messageActionEntries({ text: 'Old prompt', from: 'user' }, { hasSession: true })
  assert.deepEqual(labels(userEntries), [
    'Copy',
    'Quote in your message',
    'Ask a side question about this message',
    'Quote in new thread',
  ])
})

test('without menu context only Copy is available and More is hidden', () => {
  const target = { text: 'Subagent output', from: 'assistant', seq: 3 }
  assert.deepEqual(labels(messageActionEntries(target, null)), ['Copy'])
  assert.equal(hasMoreMessageActions(target, null), false)
  assert.deepEqual(messageActionEntries({ text: '   ', from: 'assistant', seq: 3 }, { hasSession: true }), [])
})

test('every message action label has an Indonesian translation', () => {
  const catalog = readFileSync(
    join(new URL('..', import.meta.url).pathname, '../../packages/shared/src/locales/id.ts'),
    'utf8',
  )
  const unescape = (text) => text.replace(/\\(['"\\])/g, '$1')
  const keys = new Set([
    ...[...catalog.matchAll(/^\s*(['"])((?:\\.|(?!\1).)*)\1:/gm)].map((match) => unescape(match[2])),
    ...[...catalog.matchAll(/^\s*([A-Za-z_]\w*):/gm)].map((match) => match[1]),
  ])
  const allLabels = new Set([
    ...labels(messageActionEntries({ text: 'a', from: 'assistant', seq: 1 }, { hasSession: true, canFork: true })),
    ...labels(
      messageActionEntries(
        { text: 'a', from: 'assistant', seq: 1 },
        { hasSession: true, inChat: true, canStartThread: true },
      ),
    ),
    ...labels(messageActionEntries({ text: 'a', from: 'user', seq: 1 }, { hasSession: true })),
  ])
  for (const label of allLabels) {
    assert.ok(keys.has(label), `Missing Indonesian translation for: ${label}`)
  }
})

test('the phone offers Select text after Copy, also when nothing else can be done', () => {
  const entries = messageActionEntries({ text: 'Hi', from: 'user' }, { readOnly: true, canSelectText: true })
  assert.deepEqual(labels(entries), ['Copy', 'Select text', 'Quote in new thread'])
})
