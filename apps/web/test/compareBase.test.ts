import { expect, it } from 'vitest'
import { compareBase } from '../src/changes/compareBase'

const branches = [
  // Newest first, as the host lists them.
  { name: 'perf/idle-redraws', upstream: 'origin/perf/idle-redraws' },
  { name: 'main', upstream: 'origin/main' },
  { name: 'feature', upstream: '' },
]
const on = (branch: string | null, upstream: string | null = null) => ({ branch, upstream }) as never

it('compares a branch with the default branch of the remote, and the default branch with its own upstream', () => {
  const of = (status: never) => compareBase({ status, defaultBranch: 'main', branches, picked: null }).base
  expect(of(on('feature'))).toBe('origin/main')
  expect(of(on('feature', 'origin/feature'))).toBe('origin/main')
  expect(of(on('main', 'origin/main'))).toBe('origin/main')
  expect(of(on(null))).toBe('origin/main')
})

it('never takes another branch by itself: with nothing to go by, one is asked for', () => {
  const alone = compareBase({ status: on('main'), defaultBranch: 'main', branches, picked: null })
  expect(alone).toEqual({ base: null, bases: ['perf/idle-redraws', 'feature'] })
})

it('keeps a picked base for the branch it was picked on, while it exists', () => {
  const picked = { name: 'perf/idle-redraws', branch: 'feature' }
  const of = (branch: string, rest = branches) =>
    compareBase({ status: on(branch, `origin/${branch}`), defaultBranch: 'main', branches: rest, picked }).base
  expect(of('feature')).toBe('perf/idle-redraws')
  expect(of('main')).toBe('origin/main')
  expect(of('feature', branches.slice(1))).toBe('origin/main')
})
