import { test } from 'node:test'
import assert from 'node:assert/strict'
import { identityChoices, identityOfProject, moveProject, splitDone } from '../src/runtime/threadGroups.ts'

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

test('a project moves one place in its host’s order, and not past either end', () => {
  assert.deepEqual(moveProject(['a', 'b', 'c'], 'b', -1), ['b', 'a', 'c'])
  assert.deepEqual(moveProject(['a', 'b', 'c'], 'b', 1), ['a', 'c', 'b'])
  assert.equal(moveProject(['a', 'b', 'c'], 'a', -1), null)
  assert.equal(moveProject(['a', 'b', 'c'], 'c', 1), null)
  assert.equal(moveProject(['a', 'b'], 'gone', 1), null)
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
