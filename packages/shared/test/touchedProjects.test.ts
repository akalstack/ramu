import { describe, expect, it } from 'vitest'
import { foldFinished, touchedByProject } from '../src/chat/touchedProjects'

const thread = (id: string, projectId: string, createdAt: number) => ({ id, task: { projectId, createdAt } })

describe('touchedByProject', () => {
  it('groups threads by project in the order projects were first touched, newest thread first', () => {
    const grouped = touchedByProject([
      thread('c', 'b', 3),
      thread('a', 'a', 1),
      thread('b', 'b', 2),
      thread('d', 'a', 4),
    ])
    expect(grouped.map((group) => [group.projectId, group.threads.map((entry) => entry.id)])).toEqual([
      ['a', ['d', 'a']],
      ['b', ['c', 'b']],
    ])
  })
})

describe('foldFinished', () => {
  it('keeps the open threads apart from the finished ones', () => {
    expect(foldFinished([1, 2, 3, 4], (n) => n % 2 === 0)).toEqual({ open: [1, 3], done: [2, 4] })
  })
})
