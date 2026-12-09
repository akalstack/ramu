import { test } from 'node:test'
import assert from 'node:assert/strict'
import { identityChoices, identityOfProject, splitDone } from '../src/runtime/threadGroups.ts'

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
