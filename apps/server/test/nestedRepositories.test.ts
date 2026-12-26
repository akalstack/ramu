import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { openDb } from '../src/db'
import { Workspace } from '../src/workspace/workspace'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function repo(path: string) {
  mkdirSync(path, { recursive: true })
  execFileSync('git', ['init', '-q'], { cwd: path })
}

it('adds a repository inside an added folder as its own, leaving the folder as it was', async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-nested-')))
  dirs.push(dir)
  const root = join(dir, 'garden')
  repo(join(root, 'backend'))
  repo(join(root, 'frontend'))
  writeFileSync(join(root, 'AGENTS.md'), '# notes\n')
  const workspace = new Workspace(openDb(':memory:'), join(dir, 'worktrees'))
  const folder = await workspace.addProjectFromFolder(root)
  expect(folder.repositories.map((entry) => entry.root)).toEqual([root])

  const backend = await workspace.addProjectFromFolder(join(root, 'backend'))
  expect(backend.project.id).not.toBe(folder.project.id)
  expect(backend.repositories.map((entry) => entry.root)).toEqual([join(root, 'backend')])
  expect(workspace.listRepositories(folder.project.id).map((entry) => entry.root)).toEqual([root])
})
