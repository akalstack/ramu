import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { RepositoryUse } from '@ramu/shared/workspace/repositoryRemoval'
import type { Repository, Task } from '@ramu/shared/types'
import { openDb } from '../src/db'
import { registerWorkspaceHandlers } from '../src/ipc/handlers/workspace'
import { KeyedLock } from '../src/ipc/keyedLock'
import type { HandlerContext } from '../src/ipc/types'
import { Workspace } from '../src/workspace/workspace'
import { removalsSettled } from '../src/workspace/worktreeRemoval'

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' })
const commit = (cwd: string, message: string) =>
  git(
    cwd,
    ...['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false'],
    ...['commit', '-q', '--allow-empty', '-m', message],
  )

let tmp: string
let db: ReturnType<typeof openDb>
let workspace: Workspace
let projectId: string
let api: Repository
let web: Repository
let sessions: { id: string; taskId: string; state: string; cwd: string }[]
let commands: { id: string; taskId: string; state: string }[]
let shells: { id: string; taskId: string; cwd: string; exited: boolean; running: string | null }[]
const agents = {
  list: (taskId: string) => sessions.filter((session) => session.taskId === taskId),
  withWorkspaceReservation: async (_covers: string[], action: () => Promise<unknown>) => action(),
  relocate: vi.fn(async (_id: string, _scope: { cwd: string }, _reason: string) => {}),
  uncoverRepository: vi.fn(),
  releaseIdle: vi.fn(),
}
const terminals = {
  listBackground: (taskId: string) => commands.filter((command) => command.taskId === taskId),
  listShells: (taskId: string) => shells.filter((shell) => shell.taskId === taskId),
  close: vi.fn(),
}

function call(name: string, ...args: unknown[]) {
  const method = registerWorkspaceHandlers({
    workspace,
    agents,
    terminals,
    lock: new KeyedLock(),
    host: {},
    watchers: { release() {} },
  } as unknown as HandlerContext)[name]!
  return method.run(...method.args.parse(args))
}
const review = () => call('repos.removalReview', api.id) as Promise<RepositoryUse[]>
const remove = async (detach?: string[]) => call('repos.remove', api.id, ...(detach ? [{ detach }] : []))
const copyOf = (task: Task, repo = api) => workspace.getBinding(task.id, repo.id)
const connected = () => workspace.listRepositories(projectId).map((repo) => repo.name)

async function thread(title: string) {
  const task = await workspace.createTask({ projectId, title, mode: 'worktree' })
  await workspace.setupTask(task.id)
  sessions.push({ id: `s-${title}`, taskId: task.id, state: 'idle', cwd: workspace.agentScope(task.id).cwd })
  return task
}

beforeEach(async () => {
  vi.clearAllMocks()
  sessions = []
  commands = []
  shells = []
  tmp = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-repository-removal-')))
  for (const name of ['api', 'web']) {
    mkdirSync(join(tmp, name))
    git(join(tmp, name), 'init', '-q', '-b', 'main')
    commit(join(tmp, name), 'Initial')
  }
  db = openDb(':memory:')
  workspace = new Workspace(db, join(tmp, 'worktrees'))
  projectId = workspace.createProject('Shop').id
  api = await workspace.addRepository(projectId, join(tmp, 'api'))
  web = await workspace.addRepository(projectId, join(tmp, 'web'))
})
afterEach(async () => {
  await removalsSettled()
  db.close()
  rmSync(tmp, { recursive: true, force: true })
})

it('takes only this repository out of the threads shown, keeping its branch, their other work and their agents', async () => {
  const task = await thread('Billing')
  const copy = copyOf(task)
  const other = copyOf(task, web)
  commit(copy.cwd, 'Not pushed')
  const head = git(copy.cwd, 'rev-parse', 'HEAD')
  writeFileSync(join(other.cwd, 'draft.txt'), 'still being written')
  shells.push({ id: 'shell', taskId: task.id, cwd: copy.cwd, exited: false, running: null })
  workspace.setDone(task.id, true)

  const uses = await review()
  expect(uses).toEqual([
    {
      id: task.workspaceId,
      name: expect.any(String),
      threads: [{ id: task.id, title: 'Billing' }],
      branch: copy.taskBranch,
      hold: null,
    },
  ])
  // A client that did not show the threads is told which they are, and nothing goes.
  await expect(remove()).rejects.toThrow(/own copy of api: “Billing”/)
  expect(existsSync(copy.cwd)).toBe(true)

  await remove(uses.map((use) => use.id))
  expect(connected()).toEqual(['web'])
  expect(existsSync(copy.cwd)).toBe(false)
  expect(git(api.root, 'rev-parse', copy.taskBranch!)).toBe(head)
  expect(existsSync(join(other.cwd, 'draft.txt'))).toBe(true)
  expect(workspace.listBindings(task.id).map((binding) => binding.repoName)).toEqual(['web'])
  expect(workspace.getTask(task.id)).toMatchObject({ mode: 'worktree', workspaceId: task.workspaceId })
  expect(terminals.close).toHaveBeenCalledWith('shell')
  expect(agents.uncoverRepository).toHaveBeenCalledWith(task.id, copy.cwd)
  // It still works in the same folder, so its conversation goes on where it was.
  expect(agents.relocate).not.toHaveBeenCalled()
})

it.each([
  ['working', (task: Task): void => void (sessions.find((session) => session.taskId === task.id)!.state = 'running')],
  ['working', (task: Task): void => void commands.push({ id: 'dev', taskId: task.id, state: 'running' })],
  ['changes', (task: Task) => writeFileSync(join(copyOf(task).cwd, 'wip.txt'), 'unsaved')],
  [
    'commits',
    (task: Task) => {
      git(copyOf(task).cwd, 'checkout', '-q', '--detach')
      commit(copyOf(task).cwd, 'On no branch')
    },
  ],
] as const)('keeps every copy while one thread is held by %s', async (hold, begin) => {
  const free = await thread('Finished')
  const held = await thread('Held')
  begin(held)
  const uses = await review()
  expect(uses.find((use) => use.id === held.workspaceId)?.hold).toBe(hold)
  expect(uses.find((use) => use.id === free.workspaceId)?.hold).toBeNull()
  await expect(remove(uses.map((use) => use.id))).rejects.toThrow(/working or has unsaved work/)
  expect(existsSync(copyOf(free).cwd)).toBe(true)
  expect(existsSync(copyOf(held).cwd)).toBe(true)
  expect(connected()).toEqual(['api', 'web'])
})

it('removes nothing when a thread the person was not shown uses the repository by now', async () => {
  const first = await thread('First')
  const seen = (await review()).map((use) => use.id)
  const second = await thread('Second')
  await expect(remove(seen)).rejects.toThrow(/changed. Review them again/)
  expect(existsSync(copyOf(first).cwd)).toBe(true)
  expect(existsSync(copyOf(second).cwd)).toBe(true)
})

it('is not held up by a worktree that is already gone', async () => {
  const task = await thread('Cleaned up')
  rmSync(copyOf(task).cwd, { recursive: true })
  // Even while its agent works in the thread's other repository.
  sessions[0]!.state = 'running'
  expect(await review()).toEqual([])
  await remove()
  expect(connected()).toEqual(['web'])
  expect(workspace.listBindings(task.id).map((binding) => binding.repoName)).toEqual(['web'])
})

it('disconnects a repository whose own folder is gone, leaving the files of its worktree', async () => {
  const task = await thread('Orphaned')
  const { cwd } = copyOf(task)
  writeFileSync(join(cwd, 'wip.txt'), 'unsaved')
  rmSync(api.root, { recursive: true })
  const uses = await review()
  expect(uses).toMatchObject([{ id: task.workspaceId, hold: null }])
  await remove(uses.map((use) => use.id))
  expect(connected()).toEqual(['web'])
  expect(existsSync(join(cwd, 'wip.txt'))).toBe(true)
})

it('moves threads whose worktree held nothing else to the project’s checkout', async () => {
  // Started while the project had only the one repository.
  workspace.removeRepository(web.id)
  const task = await thread('Only api')
  web = await workspace.addRepository(projectId, web.root)
  const second = await workspace.createTask({
    projectId,
    title: 'Same worktree',
    mode: 'worktree',
    workspaceId: task.workspaceId!,
  })
  const uses = await review()
  expect(uses[0]!.threads.map((entry) => entry.title)).toEqual(['Only api', 'Same worktree'])
  await remove(uses.map((use) => use.id))
  for (const id of [task.id, second.id])
    expect(workspace.getTask(id)).toMatchObject({ mode: 'current', workspaceId: null })
  expect(workspace.listWorkspaces(projectId)).toEqual([])
  expect(agents.relocate).toHaveBeenCalledWith(
    's-Only api',
    expect.objectContaining({ cwd: web.root }),
    expect.any(String),
  )
})

it('names a worktree no thread uses any more by its workspace', async () => {
  const task = await thread('Deleted later')
  await workspace.deleteTask(task.id, false)
  const uses = await review()
  expect(uses).toMatchObject([{ id: task.workspaceId, threads: [], hold: null }])
  await remove(uses.map((use) => use.id))
  expect(connected()).toEqual(['web'])
})
