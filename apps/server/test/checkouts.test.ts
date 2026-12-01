import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { openDb } from '../src/db'
import { HostFolders } from '../src/remote/hostFolders'
import { connectCheckout, findCheckouts } from '../src/workspace/checkouts'
import { Workspace } from '../src/workspace/workspace'

const wanted = { repository: 'Acme/Site', origin: 'github.com' }
let root: string
let db: ReturnType<typeof openDb>
let workspace: Workspace
const folders = new HostFolders(() => [])
const checkout = (path: string, origin: string, upstream?: string) => {
  const dir = join(root, path)
  mkdirSync(dir, { recursive: true })
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' })
  git('init', '-b', 'main')
  git('remote', 'add', 'origin', origin)
  if (upstream) git('remote', 'add', 'upstream', upstream)
  return dir
}
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-checkouts-')))
  db = openDb(join(root, 'test.sqlite'))
  workspace = new Workspace(db, join(root, 'worktrees'))
  mkdirSync(join(root, 'code'))
  vi.spyOn(workspace, 'newProjectParent').mockReturnValue(join(root, 'code'))
})
afterEach(() => {
  db.close()
  rmSync(root, { recursive: true, force: true })
})

it('finds a clone by its remote whatever its folder is called, and not one that only shares the name', async () => {
  const renamed = checkout('code/my-copy', 'git@github.com:acme/site.git')
  checkout('code/site', 'https://github.com/someone/site.git')
  checkout('code/elsewhere', 'https://gitlab.com/acme/site.git')
  checkout('code/fork', 'https://github.com/me/site.git', 'https://github.com/acme/site.git')
  expect(await findCheckouts(workspace, folders, wanted)).toEqual([{ path: renamed }])
})

it('makes a clone a project once, and connects the same project again after that', async () => {
  const path = checkout('code/site', 'https://github.com/acme/site')
  const first = await connectCheckout(workspace, folders, path, wanted)
  expect(first).toMatchObject({ project: { name: 'site' }, repository: { root: path } })
  const again = await connectCheckout(workspace, folders, path, wanted)
  expect(again.project.id).toBe(first.project.id)
  expect(again.repository.id).toBe(first.repository.id)
  expect(await findCheckouts(workspace, folders, wanted)).toEqual([{ path, project: 'site' }])
})

it('adds a clone inside a project folder to that project instead of making another', async () => {
  checkout('group/api', 'https://github.com/acme/api.git')
  const { project } = await workspace.addProjectFromFolder(join(root, 'group'))
  const path = checkout('group/site', 'https://github.com/acme/site.git')
  expect(await findCheckouts(workspace, folders, wanted)).toEqual([{ path, project: 'group' }])
  const connected = await connectCheckout(workspace, folders, path, wanted)
  expect(connected.project.id).toBe(project.id)
  expect(workspace.listRepositories(project.id).map((repo) => repo.name)).toContain('site')
})

it('refuses another repository, a fork of it and a plain folder, and adds nothing', async () => {
  const before = workspace.listProjects().length
  const other = checkout('code/other', 'https://github.com/acme/other.git')
  const fork = checkout('code/fork', 'https://github.com/me/site.git', 'https://github.com/acme/site.git')
  for (const path of [other, fork])
    await expect(connectCheckout(workspace, folders, path, wanted)).rejects.toThrow('does not push to Acme/Site')
  mkdirSync(join(root, 'plain'))
  await expect(connectCheckout(workspace, folders, join(root, 'plain'), wanted)).rejects.toThrow('not a Git repository')
  expect(workspace.listProjects().length).toBe(before)
})
