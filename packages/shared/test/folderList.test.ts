import { expect, it } from 'vitest'
import { folderOfPath, folderRows } from '../src/review/folderList'

it('lists files under their folder, keeping each folder together', () => {
  const rows = folderRows(['README.md', 'src/a.ts', 'test/b.ts', 'src/c.ts'], folderOfPath)
  expect(rows.map((row) => row.file ?? `[${row.folder}]`)).toEqual([
    'README.md',
    '[src]',
    'src/a.ts',
    'src/c.ts',
    '[test]',
    'test/b.ts',
  ])
})
