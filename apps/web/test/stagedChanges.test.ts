import { expect, it, vi } from 'vitest'
import { commitStaged, unsavedCount, withStaged, type StagedChanges } from '../src/settings/stagedChanges'

const none: StagedChanges = new Map()

it('tracks a setting only while it differs from what is saved', () => {
  const apply = vi.fn()
  const changed = withStaged(none, 'theme', 'rose', 'sand', apply)
  expect(changed.get('theme')?.value).toBe('rose')
  expect(withStaged(changed, 'theme', 'sand', 'sand', apply).size).toBe(0)
  expect(apply).not.toHaveBeenCalled()
})

it('compares lists by value, so undoing a toggle is no change', () => {
  const changed = withStaged(none, 'defaults', ['a', 'b'], ['a'], vi.fn())
  expect(withStaged(changed, 'defaults', ['a'], ['a'], vi.fn()).size).toBe(0)
})

it('applies in order and keeps what a failure left unapplied', async () => {
  const seen: string[] = []
  let changes = withStaged(none, 'one', 1, 0, () => seen.push('one'))
  changes = withStaged(changes, 'two', 2, 0, () => {
    throw new Error('refused')
  })
  changes = withStaged(changes, 'three', 3, 0, () => seen.push('three'))
  const { left, error } = await commitStaged(changes)
  expect(seen).toEqual(['one'])
  expect([...left.keys()]).toEqual(['two', 'three'])
  expect(error).toEqual(new Error('refused'))
})

it('counts each unsaved change once, so the note matches what Save writes', () => {
  const nothing = { paths: [], marked: new Set<string>(), models: false, environment: false, staged: 0 }
  expect(unsavedCount(nothing)).toBe(0)
  // A path both changed and marked by a reset is one change; the model sets count once however they were touched.
  expect(
    unsavedCount({
      paths: ['accent', 'fontSize'],
      marked: new Set(['accent', '$models']),
      models: true,
      environment: true,
      staged: 2,
    }),
  ).toBe(6)
  // A reset back to the saved value still waits for Save.
  expect(unsavedCount({ ...nothing, marked: new Set(['sidebarWidth']) })).toBe(1)
})
