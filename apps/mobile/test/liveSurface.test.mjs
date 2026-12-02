import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newLiveUse, dismissLiveUse } from '../src/runtime/liveSurface.ts'

const tool = (id, name) => ({ kind: 'tool', id, source: { name } })
const user = { kind: 'user' }

test('calls already in the transcript on opening do not pop a view', () => {
  const state = { seen: null, dismissedAfter: 0 }
  assert.equal(newLiveUse([user, tool('a', 'mcp__ramu__browser_open')], state), null)
  assert.equal(newLiveUse([user, tool('a', 'mcp__ramu__browser_open')], state), null)
})

test('a new browser, computer or device call opens that surface once', () => {
  const state = { seen: null, dismissedAfter: 0 }
  const items = [user]
  newLiveUse(items, state)
  items.push(tool('b', 'mcp__ramu__test_device_tap'))
  assert.equal(newLiveUse(items, state), 'device')
  assert.equal(newLiveUse(items, state), null)
  items.push(tool('c', 'mcp__ramu__browser_status'))
  assert.equal(newLiveUse(items, state), null)
})

test('closing the view keeps it closed until the next user message', () => {
  const state = { seen: null, dismissedAfter: 0 }
  const items = [user]
  newLiveUse(items, state)
  items.push(tool('b', 'mcp__ramu__computer_click'))
  assert.equal(newLiveUse(items, state), 'computer')
  dismissLiveUse(items, state)
  items.push(tool('c', 'mcp__ramu__computer_click'))
  assert.equal(newLiveUse(items, state), null)
  items.push(user, tool('d', 'mcp__ramu__browser_navigate'))
  assert.equal(newLiveUse(items, state), 'browser')
})
