import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appModule } from './tsModule.mjs'

const { identityChoices, identityOfProject, inIdentityView, pinnedSplit, splitDone } = appModule('runtime/threadGroups')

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
    settings: { identities: identities.map(([id, name], index) => ({ id, name, isDefault: index === 0 })) },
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
  // Chats are in no project, so they act as the host's default identity (Work on a).
  assert.equal(identityOfProject(snapshots, 'a', 'no-project'), 'work')
  assert.equal(identityOfProject(snapshots, 'c', 'no-project'), undefined)
  assert.equal(inIdentityView('work', 'home'), false)
  assert.equal(inIdentityView('home', 'home'), true)
  assert.equal(inIdentityView(undefined, 'home'), true)
  assert.equal(inIdentityView('home', null), true)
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

test('pinned threads keep their own section, narrowed to an identity like the rest, in either sort', () => {
  const open = [
    { id: 'a', pinnedAt: 1, position: 0, lastActiveAt: 9 },
    { id: 'b', pinnedAt: 2, position: 1, lastActiveAt: 1 },
    { id: 'other', pinnedAt: 3, lastActiveAt: 5 },
    { id: 'c', pinnedAt: null, position: 1, lastActiveAt: 8 },
    { id: 'd', pinnedAt: null, position: 0, lastActiveAt: 2 },
  ]
  const ids = (list) => list.map((thread) => thread.id)
  const mine = (thread) => thread.id !== 'other'
  const auto = pinnedSplit(open, 'auto', mine)
  assert.deepEqual(ids(auto.pinned), ['b', 'a'])
  assert.deepEqual(ids(auto.unpinned), ['c', 'd'])
  const manual = pinnedSplit(open, 'manual', mine)
  assert.deepEqual(ids(manual.pinned), ['a', 'b'])
  assert.deepEqual(ids(manual.unpinned), ['d', 'c'])
})
