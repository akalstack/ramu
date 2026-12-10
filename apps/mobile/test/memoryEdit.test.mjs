import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  MEMORY_TITLE_MAX,
  memoryDraft,
  memoryDraftProblem,
  memoryInput,
  memoryRevisions,
  shownMemories,
  withMemory,
  withoutMemory,
} from '../src/runtime/memoryEdit.ts'

const note = (id, extra = {}) => ({
  id,
  projectId: null,
  kind: 'user',
  title: id,
  content: `${id} content`,
  tags: [],
  importance: 3,
  status: 'active',
  archivedReason: null,
  source: { actor: 'user' },
  createdAt: 1,
  updatedAt: 1,
  lastUsedAt: null,
  useCount: 0,
  expiresAt: null,
  ...extra,
})

test('search finds notes by any word in their title, text or tags, most important first, one status at a time', () => {
  const list = [
    note('tabs', { content: 'Prefers tabs over spaces', importance: 3 }),
    note('deploy', { content: 'Deploy with fly', tags: ['infra'], importance: 5 }),
    note('old', { content: 'Prefers spaces', status: 'archived' }),
  ]
  assert.deepEqual(
    shownMemories(list, '', false).map((m) => m.id),
    ['deploy', 'tabs'],
  )
  assert.deepEqual(
    shownMemories(list, 'spaces prefers', false).map((m) => m.id),
    ['tabs'],
  )
  assert.deepEqual(
    shownMemories(list, 'infra', false).map((m) => m.id),
    ['deploy'],
  )
  assert.deepEqual(
    shownMemories(list, 'spaces', true).map((m) => m.id),
    ['old'],
  )
})

test('an edit starts from the note’s own values and a new note from every project, and saves trimmed', () => {
  const existing = note('a', { projectId: 'p', kind: 'project', importance: 5, tags: ['x'] })
  assert.deepEqual(memoryDraft(existing), {
    projectId: 'p',
    kind: 'project',
    title: 'a',
    content: 'a content',
    tags: ['x'],
    importance: 5,
    expiresAt: null,
  })
  assert.equal(memoryDraft().projectId, null)
  assert.equal(memoryDraftProblem(memoryDraft()), 'Give it a title')
  assert.equal(memoryDraftProblem({ ...memoryDraft(), title: 'T', content: '  ' }), 'Write what agents should remember')
  assert.equal(
    memoryDraftProblem({ ...memoryDraft(), title: 'x'.repeat(MEMORY_TITLE_MAX + 1), content: 'c' }),
    'The title is too long',
  )
  assert.equal(memoryDraftProblem({ ...memoryDraft(), title: 'T', content: 'c' }), null)
  const input = memoryInput({ ...memoryDraft(), title: ' T ', content: ' c\n' })
  assert.equal(input.title, 'T')
  assert.equal(input.content, 'c')
})

test('a saved note replaces its old copy or joins the list, and a delete leaves the rest as they were', () => {
  const list = [note('a'), note('b')]
  const edited = withMemory(list, note('a', { title: 'A2' }))
  assert.deepEqual(
    edited.map((m) => m.title),
    ['A2', 'b'],
  )
  assert.deepEqual(
    withMemory(list, note('c')).map((m) => m.id),
    ['a', 'b', 'c'],
  )
  assert.deepEqual(
    withoutMemory(list, 'a').map((m) => m.id),
    ['b'],
  )
  assert.equal(list.length, 2)
})

test('history keeps the host’s index for each entry and offers Restore only where there is earlier text', () => {
  const revisions = memoryRevisions([
    { action: 'update', actor: 'agent', reason: null, before: { title: 'Old', content: 'Older text' }, at: 3 },
    { action: 'create', actor: 'user', reason: null, before: null, at: 1 },
    { action: 'archive', actor: 'dream', reason: 'stale', before: { status: 'active' }, at: 2 },
  ])
  assert.deepEqual(
    revisions.map((entry) => [entry.index, entry.restorable]),
    [
      [0, true],
      [1, false],
      [2, false],
    ],
  )
})
