import { expect, it } from 'vitest'
import type { GitStatusEntry } from '@ramu/shared/types'
import { gitMarks } from '../src/sidebar/explorer/gitMarks'

const entry = (path: string, unstaged: GitStatusEntry['unstaged'], staged: GitStatusEntry['staged'] = null) => ({
  path,
  unstaged,
  staged,
})

it('marks each changed file with its letter and tone, the working tree winning over the index', () => {
  const marks = gitMarks([
    entry('src/a.ts', 'modified', 'added'),
    entry('src/b.ts', null, 'added'),
    entry('src/new.ts', 'untracked'),
    entry('old.ts', 'deleted'),
  ])
  expect(marks.files.get('src/a.ts')).toEqual({ letter: 'M', tone: 'modified' })
  expect(marks.files.get('src/b.ts')).toEqual({ letter: 'A', tone: 'added' })
  expect(marks.files.get('src/new.ts')).toEqual({ letter: 'U', tone: 'added' })
  expect(marks.files.get('old.ts')).toEqual({ letter: 'D', tone: 'deleted' })
  expect(marks.deleted).toEqual(['old.ts'])
})

it('marks every folder above a change, and an untracked folder Git names whole', () => {
  const marks = gitMarks([entry('apps/server/src/x.ts', 'modified'), entry('docs/drafts/', 'untracked')])
  expect([...marks.dirs].sort()).toEqual(['apps', 'apps/server', 'apps/server/src', 'docs'])
  expect(marks.files.get('docs/drafts')).toEqual({ letter: 'U', tone: 'added' })
})

it('skips entries with no change on either side', () => {
  const marks = gitMarks([entry('a.ts', null, null)])
  expect(marks.files.size).toBe(0)
  expect(marks.dirs.size).toBe(0)
})
