import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { identityChoices, identityOfProject, splitDone } = appModule('runtime/threadGroups')

test('threads marked done leave their states for one Done list, most recently finished first', () => {
  const { open, done } = splitDone([
    { id: 'a', doneAt: null },
    { id: 'b', doneAt: 10 },
    { id: 'c', doneAt: 30 },
    { id: 'd' },
  ])
  assert.deepEqual(
    open.map((thread) => thread.id),
    ['a', 'd'],
  )
  assert.deepEqual(
    done.map((thread) => thread.id),
    ['c', 'b'],
  )
})

test('identities to filter by span the shown hosts by id, from two of them, and each project reads its own host', () => {
  const snapshot = (identities, projects) => ({
    settings: { identities: identities.map(([id, name]) => ({ id, name })) },
    projects: projects.map(([projectId, identityId]) => ({ projectId, identityId })),
  })
  const snapshots = new Map([
    ['a', snapshot([['work', 'Work']], [['p', 'work']])],
    [
      'b',
      snapshot(
        [
          ['work', 'Work'],
          ['home', 'Home'],
        ],
        [['p', 'home']],
      ),
    ],
  ])
  assert.equal(identityChoices(snapshots, ['a']), null)
  assert.deepEqual(
    identityChoices(snapshots, ['a', 'b']).map((identity) => identity.name),
    ['Work', 'Home'],
  )
  // A host with one identity still names it, so narrowing to Work keeps that host's projects.
  assert.equal(identityOfProject(snapshots, 'a', 'a:p'), 'work')
  assert.equal(identityOfProject(snapshots, 'b', 'b:p'), 'home')
  assert.equal(identityOfProject(snapshots, 'c', 'c:p'), undefined)
  assert.equal(identityOfProject(snapshots, 'a', 'no-project'), undefined)
})

test('a thread still delivering stays with the open threads, even when it was marked done', () => {
  const { open, done } = splitDone([
    { id: 'delivering', doneAt: 10, delivery: { position: 1, state: 'landing', step: 'checking' } },
    { id: 'landed', doneAt: 20, delivery: null },
  ])
  assert.deepEqual(
    open.map((thread) => thread.id),
    ['delivering'],
  )
  assert.deepEqual(
    done.map((thread) => thread.id),
    ['landed'],
  )
})

test('a finished thread whose work landed lists under Done, as the desktop’s “done” row counts it', () => {
  const thread = (id, extra) => ({
    id,
    status: 'idle',
    executionState: 'idle',
    lastActiveAt: 5,
    doneAt: null,
    ...extra,
  })
  const pushed = { state: 'delivered', delivered: { via: 'pushed', branch: 'main', commit: 'abc' } }
  const { open, done } = splitDone([
    thread('landed-main', { lifecycle: pushed, lastActiveAt: 40 }),
    thread('merged', { pullRequest: { number: 7, state: 'merged', url: 'https://x/7' }, lastActiveAt: 30 }),
    thread('own-branch', { lifecycle: { ...pushed, delivered: { ...pushed.delivered, branch: 'ramu/x' } } }),
    thread('asking', { lifecycle: pushed, status: 'needs-input' }),
    thread('running', { lifecycle: pushed, status: 'running', executionState: 'running' }),
    thread('marked', { doneAt: 20 }),
  ])
  assert.deepEqual(
    done.map((entry) => entry.id),
    ['landed-main', 'merged', 'marked'],
  )
  assert.deepEqual(
    open.map((entry) => entry.id),
    ['own-branch', 'asking', 'running'],
  )
})
