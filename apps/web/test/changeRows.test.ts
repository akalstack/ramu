import { expect, it } from 'vitest'
import type { GitStatusEntry } from '@ramu/shared/types'
import { changeRows, pathsOf, selectRows } from '../src/changes/changeRows'

const entry = (path: string, patch: Partial<GitStatusEntry>) =>
  ({ path, staged: null, unstaged: null, ...patch }) as GitStatusEntry

const rows = changeRows([
  entry('both.ts', { staged: 'modified', unstaged: 'modified' }),
  entry('new.ts', { unstaged: 'untracked' }),
  entry('to.ts', { staged: 'renamed', origPath: 'from.ts' }),
  entry('clash.ts', { staged: 'unmerged', unstaged: 'unmerged' }),
])

it('lists staged rows first, a file changed twice on both sides, and leaves conflicts out', () => {
  expect(rows.map((row) => row.key)).toEqual(['s:both.ts', 's:to.ts', 'u:both.ts', 'u:new.ts'])
})

it('names each file once, with a rename’s old name only for a stash', () => {
  expect(pathsOf(rows)).toEqual(['both.ts', 'to.ts', 'new.ts'])
  expect(pathsOf(rows, true)).toEqual(['both.ts', 'from.ts', 'to.ts', 'new.ts'])
})

it('picks one row, toggles with ⌘ and takes the range with ⇧', () => {
  const click = (picked: string[], key: string, mode: { toggle?: boolean; range?: boolean } = {}) =>
    [...selectRows(rows, new Set(picked), picked[0] ?? null, key, { toggle: false, range: false, ...mode })].sort()
  expect(click(['s:both.ts'], 'u:new.ts')).toEqual(['u:new.ts'])
  expect(click(['s:both.ts'], 'u:new.ts', { toggle: true })).toEqual(['s:both.ts', 'u:new.ts'])
  expect(click(['s:both.ts'], 's:both.ts', { toggle: true })).toEqual([])
  expect(click(['s:to.ts'], 'u:new.ts', { range: true })).toEqual(['s:to.ts', 'u:both.ts', 'u:new.ts'])
})
