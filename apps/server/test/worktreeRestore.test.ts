import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Task } from '@ramu/shared/types'
import { openDb, type Db } from '../src/db'
import { currentBranch } from '../src/workspace/git'
import { Workspace } from '../src/workspace/workspace'
import * as folders from '../src/workspace/ramuFolder'

let tmp: string, db: Db, ws: Workspace, projectId: string
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
const repository = (name: string) => {
  const root = join(tmp, name)
  mkdirSync(root)
  git(root, 'init', '-b', 'main')
  git(root, 'config', 'user.email', 'test@example.com')
  git(root, 'config', 'user.name', 'Test')
  writeFileSync(join(root, 'a.txt'), name)
  git(root, 'add', '.')
  git(root, 'commit', '-m', 'Initial')
  return root
}
/** A thread with its own worktree of each named repository, each holding one commit of its own. */
const thread = async (...names: string[]): Promise<{ task: Task; folders: string[]; roots: string[] }> => {
  const roots = names.map(repository)
  projectId = ws.createProject('Shop').id
  for (const root of roots) await ws.addRepository(projectId, root)
  const task = await ws.createTask({ projectId, title: 'Booking', mode: 'worktree' })
  const bindings = await ws.setupTask(task.id)
  expect(bindings.every((binding) => binding.setupState === 'ready')).toBe(true)
  for (const { cwd } of bindings) {
    writeFileSync(join(cwd, 'own.txt'), 'own work')
    git(cwd, 'add', '.')
    git(cwd, 'commit', '-m', 'Own work')
  }
  return { task, folders: bindings.map((binding) => binding.cwd), roots }
}

beforeEach(() => {
  tmp = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-restore-')))
  db = openDb(':memory:')
  ws = new Workspace(db, join(tmp, 'worktrees'))
})
afterEach(() => {
  vi.restoreAllMocks()
  db.close()
  rmSync(tmp, { recursive: true, force: true })
})

it('makes a missing worktree again at its path, on its branch, whether Git still lists it or not', async () => {
  const {
    task,
    folders: [folder],
    roots: [root],
  } = await thread('site')
  const branch = await currentBranch(folder!)
  expect(await ws.bringWorktreesBack(task.id)).toEqual([])
  for (const prune of [false, true]) {
    rmSync(folder!, { recursive: true })
    if (prune) git(root!, 'worktree', 'prune')
    expect(ws.worktreeMissing(task.id)).toBe(true)
    expect(await ws.bringWorktreesBack(task.id)).toEqual([{ repoName: 'site', branch, kept: [] }])
    expect(ws.worktreeMissing(task.id)).toBe(false)
    expect(await currentBranch(folder!)).toBe(branch)
    expect(readFileSync(join(folder!, 'own.txt'), 'utf8')).toBe('own work')
  }
})

it('brings back only the missing folder of several, and leaves the others with their changes', async () => {
  const { task, folders: paths } = await thread('app', 'site')
  writeFileSync(join(paths[0]!, 'own.txt'), 'not committed')
  rmSync(paths[1]!, { recursive: true })
  expect((await ws.bringWorktreesBack(task.id)).map((entry) => entry.repoName)).toEqual(['site'])
  expect(readFileSync(join(paths[0]!, 'own.txt'), 'utf8')).toBe('not committed')
  expect(readFileSync(join(paths[1]!, 'own.txt'), 'utf8')).toBe('own work')
})

it('makes a branch again from where it was pushed', async () => {
  const {
    task,
    folders: [folder],
    roots: [root],
  } = await thread('site')
  const branch = (await currentBranch(folder!))!
  git(tmp, 'clone', '--bare', root!, 'remote.git')
  git(root!, 'remote', 'add', 'origin', join(tmp, 'remote.git'))
  rmSync(folder!, { recursive: true })
  git(root!, 'worktree', 'prune')
  git(root!, 'branch', '-D', branch)
  await ws.bringWorktreesBack(task.id)
  expect(readFileSync(join(folder!, 'own.txt'), 'utf8')).toBe('own work')
  expect(git(folder!, 'rev-parse', '--abbrev-ref', '@{upstream}')).toBe(`origin/${branch}`)
})

it('changes nothing, and says why, when one of several branches is gone', async () => {
  const { task, folders: paths, roots } = await thread('app', 'site')
  const branch = (await currentBranch(paths[1]!))!
  for (const path of paths) rmSync(path, { recursive: true })
  for (const root of roots) git(root, 'worktree', 'prune')
  git(roots[1]!, 'branch', '-D', branch)
  await expect(ws.bringWorktreesBack(task.id)).rejects.toThrow(`the branch ${branch} is no longer in site`)
  expect(paths.some((path) => existsSync(path))).toBe(false)
  expect(git(roots[0]!, 'worktree', 'list').split('\n')).toHaveLength(1)
})

it('takes back what it made when a later folder cannot be made', async () => {
  const { task, folders: paths, roots } = await thread('app', 'site')
  for (const path of paths) rmSync(path, { recursive: true })
  // Git refuses to forget a locked worktree, so the second one stops after the first was made.
  git(roots[1]!, 'worktree', 'lock', paths[1]!)
  await expect(ws.bringWorktreesBack(task.id)).rejects.toThrow('The folder this thread works in is gone')
  expect(paths.some((path) => existsSync(path))).toBe(false)
  expect(git(roots[0]!, 'worktree', 'list').split('\n')).toHaveLength(1)
  expect(git(roots[0]!, 'branch', '--list', 'ramu/*')).not.toBe('')
})

it('says where the branch is checked out instead', async () => {
  const {
    task,
    folders: [folder],
    roots: [root],
  } = await thread('site')
  const branch = (await currentBranch(folder!))!
  rmSync(folder!, { recursive: true })
  git(root!, 'worktree', 'prune')
  git(root!, 'checkout', branch)
  await expect(ws.bringWorktreesBack(task.id)).rejects.toThrow(`the branch ${branch} of site is checked out in ${root}`)
})

it('asks for the drive, and makes nothing in its place, while it is not connected', async () => {
  const {
    task,
    folders: [folder],
    roots: [root],
  } = await thread('site')
  rmSync(folder!, { recursive: true })
  vi.spyOn(folders, 'driveAway').mockReturnValue(true)
  await expect(ws.bringWorktreesBack(task.id)).rejects.toThrow(
    `The drive with this folder is not connected: ${folder}. Connect it`,
  )
  expect(existsSync(folder!)).toBe(false)
  expect(git(root!, 'worktree', 'list')).toContain(folder!)
})

it('keeps what was staged and commits on no branch, and names the copies Ramu made before', async () => {
  const {
    task,
    folders: [folder],
    roots: [root],
  } = await thread('site')
  git(root!, 'update-ref', `refs/ramu/kept/${task.id}-1700000000000`, 'main')
  git(folder!, 'checkout', '--detach')
  git(folder!, 'commit', '--allow-empty', '-m', 'On no branch')
  const loose = git(folder!, 'rev-parse', 'HEAD')
  writeFileSync(join(folder!, 'staged.txt'), 'staged')
  git(folder!, 'add', '.')
  rmSync(folder!, { recursive: true })
  const [{ kept } = { kept: [] }] = await ws.bringWorktreesBack(task.id)
  expect(kept).toHaveLength(2)
  expect(kept).toContain(`refs/ramu/kept/${task.id}-1700000000000`)
  const own = kept.find((ref) => !ref.includes(task.id))!
  expect(git(root!, 'show', `${own}:staged.txt`)).toBe('staged')
  expect(git(root!, 'rev-parse', `${own}^`)).toBe(loose)
})

const goOn = (task: Task) =>
  ws.createTask(
    { projectId, title: 'Continue: Booking', mode: 'worktree', workspaceId: task.workspaceId! },
    undefined,
    undefined,
    true,
  )

it('continues in a new thread on the branch when it is free, and from it when it is not', async () => {
  const {
    task,
    folders: [folder],
    roots: [root],
  } = await thread('site')
  const branch = (await currentBranch(folder!))!
  rmSync(folder!, { recursive: true })
  const shared = await goOn(task)
  expect(shared.workspaceId).toBe(task.workspaceId)
  expect(await currentBranch(folder!)).toBe(branch)

  rmSync(folder!, { recursive: true })
  git(root!, 'worktree', 'prune')
  git(root!, 'checkout', branch)
  const apart = await goOn(task)
  expect(apart.workspaceId).not.toBe(task.workspaceId)
  const [made] = await ws.setupTask(apart.id)
  expect(made).toMatchObject({ setupState: 'ready' })
  expect(made!.cwd).not.toBe(folder)
  expect(await currentBranch(made!.cwd)).not.toBe(branch)
  expect(readFileSync(join(made!.cwd, 'own.txt'), 'utf8')).toBe('own work')
})
