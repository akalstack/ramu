import { afterEach, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HostFolders } from '../src/remote/hostFolders'

const dirs: string[] = []
const saved = process.env.RAMU_BROWSE_ROOTS
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  if (saved === undefined) delete process.env.RAMU_BROWSE_ROOTS
  else process.env.RAMU_BROWSE_ROOTS = saved
})

it('finds folders by name below the project folders, repositories and exact names first, skipping hidden and dependency folders', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'folders-')))
  dirs.push(root)
  process.env.RAMU_BROWSE_ROOTS = root
  for (const path of [
    'work/acme/ramu-docs',
    'work/acme/ramu/.git',
    'code/old/ramu-old',
    'code/app/node_modules/ramu-lib',
    '.hidden/ramu-secret',
  ])
    mkdirSync(join(root, path), { recursive: true })
  const folders = new HostFolders(() => [root])
  const found = await folders.search('RAMU')
  expect(found.map((folder) => [folder.name, folder.repo])).toEqual([
    ['ramu', true],
    ['ramu-docs', false],
    ['ramu-old', false],
  ])
  expect(await folders.search('  ')).toEqual([])
})
