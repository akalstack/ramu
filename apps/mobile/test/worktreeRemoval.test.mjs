import { test } from 'node:test'
import assert from 'node:assert/strict'
import { worktreeRemoval } from '../src/runtime/worktreeRemoval.ts'

test('a worktree a thread still uses says why it stays', () => {
  assert.deepEqual(worktreeRemoval({ name: 'Login' }, 1), {
    allowed: false,
    reason: ['Its thread uses it. Delete the thread to remove it.'],
  })
  assert.deepEqual(worktreeRemoval({ name: 'Login' }, 3).reason, [
    'Used by {0} threads. Delete them to remove it.',
    { 0: 3 },
  ])
})

test('the confirmation names the branch that keeps unpushed commits, and says uncommitted work is never removed', () => {
  const plan = worktreeRemoval({ name: 'Login', branch: 'ramu/login' }, 0)
  assert.equal(plan.allowed, true)
  assert.deepEqual(plan.title, ['Remove {0}?', { 0: 'Login' }])
  assert.match(plan.body[0], /commits not pushed yet stay on it/)
  assert.match(plan.body[0], /uncommitted changes is not removed/)
  assert.deepEqual(plan.body[1], { 0: 'ramu/login' })
  const unnamed = worktreeRemoval({ name: 'Login' }, 0)
  assert.match(unnamed.body[0], /branch is kept/)
})
