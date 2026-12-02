import { expect, it } from 'vitest'
import { chosenNotes, importGroups } from '../src/memoryImport'
import type { MemoryImportNote } from '../src/types'

const note = (title: string, group: string | null, projectId: string | null = null): MemoryImportNote => ({
  group,
  projectId,
  kind: 'project',
  title,
  content: title,
  tags: [],
})
const notes = [note('a', 'shop', 'p1'), note('b', null), note('c', 'unknown'), note('d', 'shop', 'p1')]
const groups = importGroups(notes)
const saved = (left: number[], places: [string | null, string | null | undefined][] = []) =>
  chosenNotes(notes, groups, new Set(left), new Map(places)).map((entry) => [entry.title, entry.projectId])

it('lists notes for every project first, then each project’s together', () => {
  expect(groups).toEqual([
    { name: null, projectId: null, notes: [1] },
    { name: 'shop', projectId: 'p1', notes: [0, 3] },
    { name: 'unknown', projectId: undefined, notes: [2] },
  ])
})

it('saves a project’s notes only once it is known where they go', () => {
  expect(saved([3])).toEqual([
    ['b', null],
    ['a', 'p1'],
  ])
  expect(saved([0, 1, 3], [['unknown', 'p2']])).toEqual([['c', 'p2']])
  // "All projects" is a choice; so is not importing a group whose project is known.
  expect(
    saved(
      [1],
      [
        ['unknown', null],
        ['shop', undefined],
      ],
    ),
  ).toEqual([['c', null]])
})
