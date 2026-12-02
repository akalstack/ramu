import { expect, it } from 'vitest'
import { isPersonal, personalMemoryPlan } from '../src/personalMemory'
import type { Memory } from '../src/types'

const note = (id: string, updatedAt: number, extra: Partial<Memory> = {}): Memory => ({
  id,
  projectId: null,
  kind: 'user',
  title: id,
  content: `${id} text`,
  tags: [],
  importance: 3,
  status: 'active',
  archivedReason: null,
  source: { actor: 'user', confirmed: true, sessionId: 's1' },
  createdAt: 1,
  updatedAt,
  lastUsedAt: null,
  useCount: 0,
  expiresAt: null,
  ...extra,
})

it('treats only notes about the person, for every project, as personal', () => {
  expect(isPersonal(note('a', 1))).toBe(true)
  expect(isPersonal(note('a', 1, { projectId: 'p1' }))).toBe(false)
  expect(isPersonal(note('a', 1, { kind: 'feedback' }))).toBe(false)
})

it('sends each host the newest version of a personal note it lacks or holds older, without host-only fields', () => {
  const plan = personalMemoryPlan([
    { hostId: 'mac', memories: [note('lang', 5), note('machine', 1, { kind: 'reference' })] },
    { hostId: 'linux', memories: [note('lang', 3, { content: 'old' })] },
    { hostId: 'pi', memories: [] },
  ])
  expect(plan.map((delivery) => [delivery.to, delivery.from, delivery.notes.map((n) => n.id)])).toEqual([
    ['linux', 'mac', ['lang']],
    ['pi', 'mac', ['lang']],
  ])
  expect(plan[0]!.notes[0]!.source).toEqual({ actor: 'user', confirmed: true })
})

it('sends nothing once hosts agree, and spreads an archive only to hosts that hold the note', () => {
  expect(
    personalMemoryPlan([
      { hostId: 'a', memories: [note('x', 2)] },
      { hostId: 'b', memories: [note('x', 2)] },
    ]),
  ).toEqual([])
  const archived = note('x', 9, { status: 'archived' })
  const plan = personalMemoryPlan([
    { hostId: 'a', memories: [archived] },
    { hostId: 'b', memories: [note('x', 2)] },
    { hostId: 'c', memories: [] },
  ])
  expect(plan.map((delivery) => delivery.to)).toEqual(['b'])
})

it('takes a note out of personal everywhere when its newest version moved to a project', () => {
  const plan = personalMemoryPlan([
    { hostId: 'a', memories: [note('x', 9, { kind: 'project', projectId: 'p' })] },
    { hostId: 'b', memories: [note('x', 2)] },
    { hostId: 'c', memories: [] },
  ])
  expect(plan.map((delivery) => [delivery.to, delivery.notes[0]!.kind])).toEqual([['b', 'project']])
})
