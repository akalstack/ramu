import { expect, it } from 'vitest'
import { changesChoice, changesKey, changesRequest, chooseChanges } from '../src/changes/changesChoice'

const own = (taskId: string) => taskId === 'mine'

it("sends a file's change and the thread's own run or checkout to its one Changes tab", () => {
  expect(changesRequest({ kind: 'diff', repoId: 'r', path: 'a.ts', staged: 'all' }, own)).toEqual({
    repoId: 'r',
    scope: 'uncommitted',
    file: { path: 'a.ts', staged: 'all' },
  })
  expect(changesRequest({ kind: 'review', taskId: 'mine', reviewId: 'run', fileId: 'f' }, own)).toMatchObject({
    scope: 'turn',
    review: { id: 'run', taskId: 'mine', fileId: 'f' },
  })
  expect(changesRequest({ kind: 'checkout', taskId: 'mine' }, own)).toEqual({ scope: null })
})

it('leaves a commit, a stash and another thread their own tabs', () => {
  expect(changesRequest({ kind: 'diff', repoId: 'r', path: 'a.ts', staged: false, oid: 'c1' }, own)).toBeNull()
  expect(
    changesRequest({ kind: 'diff', repoId: 'r', path: 'a.ts', staged: false, stash: true, oid: 'c1' }, own),
  ).toBeNull()
  expect(changesRequest({ kind: 'review', taskId: 'another', reviewId: 'run' }, own)).toBeNull()
  expect(changesRequest({ kind: 'checkout', taskId: 'another' }, own)).toBeNull()
  expect(changesRequest({ kind: 'scm' }, own)).toBeNull()
})

it('keeps one choice per checkout and starts over in another repository', () => {
  const key = changesKey('host', 'checkout')
  chooseChanges(key, { repoId: 'one' })
  chooseChanges(key, { scope: 'uncommitted', file: { path: 'a.ts', staged: false } })
  expect(changesChoice(key)).toMatchObject({ repoId: 'one', file: { path: 'a.ts' } })
  expect(changesChoice(changesKey('other-host', 'checkout')).repoId).toBeNull()
  chooseChanges(key, { repoId: 'two' })
  expect(changesChoice(key)).toMatchObject({ repoId: 'two', scope: null, file: null })
})
