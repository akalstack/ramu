import { test } from 'node:test'
import assert from 'node:assert/strict'
import { focusedStack, threadOpening } from '../src/runtime/threadOpening.ts'

const chat = (id, name = 'chat/[id]/index') => ({ name, params: { id } })

test('a notification for the thread on screen leaves it as it is, instead of stacking another copy', () => {
  const state = { index: 1, routes: [{ name: '(tabs)' }, chat('a')] }
  assert.equal(threadOpening(focusedStack(state), 'a'), 'stay')
  assert.equal(threadOpening(focusedStack(state), 'b'), 'open')
})

test('the Live Activity screen goes back to the thread under it rather than opening it again', () => {
  const stack = [{ name: '(tabs)' }, chat('a', 'chat/[id]'), { name: 'activity' }]
  assert.equal(threadOpening(stack, 'a'), 'back')
})

test('the focused stack is the innermost navigator the person is looking at', () => {
  const state = {
    index: 0,
    routes: [{ name: 'root', state: { index: 1, routes: [{ name: '(tabs)' }, chat('a')] } }],
  }
  assert.deepEqual(
    focusedStack(state).map((route) => route.name),
    ['(tabs)', 'chat/[id]/index'],
  )
})
