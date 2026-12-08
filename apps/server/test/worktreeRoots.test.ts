import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { WorktreeRoots } from '../src/workspace/worktreeRoots'

let dir: string, home: string, drive: string, locked: string

// Folders under `drive` and `locked` stand for two other volumes; everything else is the home volume.
const deviceOf = (path: string) =>
  path === drive || path.startsWith(drive + sep) ? 2 : path === locked || path.startsWith(locked + sep) ? 3 : 1

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ramu-roots-'))
  home = join(dir, 'home', '.ramu', 'worktrees')
  drive = join(dir, 'Drive')
  locked = join(dir, 'Locked')
  for (const folder of [home, join(drive, 'Projects', 'shop'), join(locked, 'shop')])
    mkdirSync(folder, { recursive: true })
})
afterEach(() => {
  chmodSync(locked, 0o755)
  rmSync(dir, { recursive: true, force: true })
})

it('puts a project on another volume’s worktrees at that volume’s root, so dependencies link instead of copying', () => {
  const roots = new WorktreeRoots(home, true, deviceOf)
  const root = roots.rootFor(join(drive, 'Projects', 'shop'))
  expect(root).toBe(join(drive, '.ramu', 'worktrees'))
  expect(existsSync(root)).toBe(true)
  // A project on the home volume, or one whose folder is gone, keeps the default folder.
  expect(roots.rootFor(join(dir, 'home', 'code', 'app'))).toBe(home)
  expect(new WorktreeRoots(home, true).rootFor(join(dir, 'missing'))).toBe(home)
  expect(roots.all([join(drive, 'Projects', 'shop'), join(dir, 'home')])).toEqual([home, root])
})

it('keeps the default folder when the person chose it or the other volume cannot be written', () => {
  expect(new WorktreeRoots(home, false, deviceOf).rootFor(join(drive, 'Projects', 'shop'))).toBe(home)
  chmodSync(locked, 0o555)
  expect(new WorktreeRoots(home, true, deviceOf).rootFor(join(locked, 'shop'))).toBe(home)
  expect(existsSync(join(locked, '.ramu'))).toBe(false)
})
