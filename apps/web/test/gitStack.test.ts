import { describe, expect, it } from 'vitest'
import { changeRows } from '../src/changes/changeRows'
import { patchStack, workingStack } from '../src/changes/gitStack'

describe('stacks of changed files', () => {
  it('lists a file staged and edited again twice, each part with its own size and tick', () => {
    const rows = changeRows([
      { path: 'a.ts', staged: 'modified', unstaged: 'modified' },
      { path: 'new.ts', staged: null, unstaged: 'untracked' },
    ])
    const files = workingStack('here', rows, [
      { path: 'a.ts', staged: true, added: 2, removed: 1, signature: 'x' },
      { path: 'a.ts', staged: false, added: 5, removed: 0, signature: 'y' },
    ])
    expect(files.map(({ id, status, addedLines, mark }) => ({ id, status, addedLines, mark }))).toEqual([
      { id: 'here:s:a.ts', status: 'modified', addedLines: 2, mark: 's:a.ts\nx' },
      { id: 'here:u:a.ts', status: 'modified', addedLines: 5, mark: 'u:a.ts\ny' },
      // Not measured, so a tick on it could outlive what was read.
      { id: 'here:u:new.ts', status: 'added', addedLines: undefined, mark: null },
    ])
  })

  it('takes a comparison\u2019s files with what they became', () => {
    const files = patchStack('main', [
      { path: 'gone.ts', status: 'removed', additions: 0, deletions: 3, patch: '@@ -1,3 +0,0 @@' },
      { path: 'logo.png', status: 'modified', additions: 0, deletions: 0, patch: null },
    ])
    expect(files.map(({ id, status, binary }) => ({ id, status, binary }))).toEqual([
      { id: 'main:gone.ts', status: 'deleted', binary: false },
      { id: 'main:logo.png', status: 'modified', binary: true },
    ])
  })
})
