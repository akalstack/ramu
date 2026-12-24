import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import type { ArchivedDeletion, ArchivedRef } from '@ramu/shared/archivedDeletion'
import { NO_PROJECT } from '@ramu/shared/types'
import { openDb } from '../src/db'
import { registerCleanupHandlers } from '../src/ipc/handlers/cleanup'
import { KeyedLock } from '../src/ipc/keyedLock'
import type { HandlerContext } from '../src/ipc/types'
import { deviceMayInvoke } from '../src/remote/access'
import type { DeviceInfo } from '../src/remote/devices'
import { SqliteBackgroundTerminalHistory } from '../src/workspace/backgroundTerminalHistory'
import { TerminalService } from '../src/workspace/pty'
import { Workspace } from '../src/workspace/workspace'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const close of cleanups.splice(0).reverse()) close()
})

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' })

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'ramu-delete-all-'))
  const db = openDb(join(directory, 'test.sqlite'))
  const workspace = new Workspace(db, join(directory, 'worktrees'))
  const terminals = new TerminalService(
    () => {},
    () => {},
    () => {},
    new SqliteBackgroundTerminalHistory(db),
  )
  const sessions = new Map<string, { id: string; state: string; parentId: null }>()
  const agents = {
    list: vi.fn((taskId: string) => (sessions.has(taskId) ? [sessions.get(taskId)!] : [])),
    stopAndWait: vi.fn(async (_id: string) => {}),
    expireRequests: vi.fn(),
  }
  const table = registerCleanupHandlers({
    workspace,
    terminals,
    agents,
    lock: new KeyedLock(),
    host: { send: () => {} },
    watchers: { release() {} },
    activity: { run: (_label: string, _detail: unknown, work: () => Promise<void>) => work() },
    loadPreferences: () => ({ doneArchiveDays: 0, cleanupArchivedDays: 0 }),
  } as unknown as HandlerContext)
  const call = <T>(name: string, ...args: unknown[]) => {
    const method = table[name]!
    return method.run(...method.args.parse(args)) as T
  }
  cleanups.push(() => {
    terminals.closeAll()
    db.close()
    rmSync(directory, { recursive: true, force: true })
  })

  const archived = async (title: string) => {
    const task = await workspace.createTask({ projectId: NO_PROJECT, title, mode: 'current' })
    workspace.setArchived(task.id, true)
    return task.id
  }
  /** An archived thread with its own worktree, in a repository whose branches nothing else holds. */
  let repository: { project: string; repo: string } | undefined
  const isolated = async (title: string) => {
    if (!repository) {
      const dir = join(directory, 'repo')
      execFileSync('git', ['init', '-q', '-b', 'main', dir])
      git(dir, 'config', 'user.email', 'test@example.com')
      git(dir, 'config', 'user.name', 'Test')
      writeFileSync(join(dir, 'app.txt'), 'one\n')
      git(dir, 'add', '-A')
      git(dir, 'commit', '-qm', 'Start')
      const project = workspace.createProject('Shop')
      const repo = await workspace.addRepository(project.id, dir)
      repository = { project: project.id, repo: repo.id }
    }
    const plan = await workspace.planWorktrees(repository.project, title, [repository.repo])
    const task = await workspace.createTask({ projectId: repository.project, title, mode: 'worktree' }, plan)
    await workspace.setupTask(task.id)
    workspace.setArchived(task.id, true)
    return { id: task.id, cwd: workspace.listBindings(task.id)[0]!.cwd }
  }
  const refs = () => call<ArchivedRef[]>('tasks.archivedRefs')
  const finished = async () => {
    await vi.waitFor(() => expect(call<ArchivedDeletion>('tasks.archivedDeletion').running).toBe(false), {
      timeout: 20_000,
    })
    return call<ArchivedDeletion>('tasks.archivedDeletion')
  }
  const remaining = () => workspace.listTasks().map((task) => task.id)
  return { workspace, terminals, agents, sessions, call, archived, isolated, refs, finished, remaining }
}

it('deletes every archived thread, past one page, and nothing that is not archived', async () => {
  const f = fixture()
  for (let index = 0; index < 30; index++) await f.archived(`Old ${index}`)
  const open = await f.workspace.createTask({ projectId: NO_PROJECT, title: 'Open', mode: 'current' })
  expect(f.call('tasks.archivedDeletion')).toBeNull()
  f.call('tasks.deleteArchived', f.refs())
  expect(await f.finished()).toMatchObject({ total: 30, handled: 30, deleted: 30, kept: {}, left: 0 })
  expect(f.remaining()).toEqual([open.id])
})

it('keeps uncommitted work, unpushed commits, Keep and running agents, and deletes a clean worktree', async () => {
  const f = fixture()
  const clean = await f.isolated('Clean')
  const dirty = await f.isolated('Dirty')
  writeFileSync(join(dirty.cwd, 'app.txt'), 'two\n')
  const unpushed = await f.isolated('Unpushed')
  writeFileSync(join(unpushed.cwd, 'new.txt'), 'new\n')
  git(unpushed.cwd, 'add', '-A')
  git(unpushed.cwd, 'commit', '-qm', 'Only here')
  const kept = await f.archived('Kept')
  f.call('threads.keep', kept)
  const working = await f.archived('Working')
  f.sessions.set(working, { id: 's', state: 'running', parentId: null })

  f.call('tasks.deleteArchived', f.refs())
  expect(await f.finished()).toMatchObject({
    deleted: 1,
    kept: { uncommitted: 1, unpushed: 1, keep: 1, working: 1 },
  })
  expect(f.remaining().sort()).toEqual([dirty.id, unpushed.id, kept, working].sort())
  expect(existsSync(clean.cwd)).toBe(false)
  expect(existsSync(dirty.cwd) && existsSync(unpushed.cwd)).toBe(true)
  expect(f.agents.stopAndWait).not.toHaveBeenCalled()
}, 30_000)

it.skipIf(process.platform === 'win32')('keeps a thread the single delete refuses', async () => {
  const f = fixture()
  const id = await f.archived('Serving')
  f.terminals.launchBackground(id, null, tmpdir(), 'sleep 300')
  f.call('tasks.deleteArchived', f.refs())
  expect(await f.finished()).toMatchObject({ deleted: 0, kept: { command: 1 } })
  expect(f.remaining()).toEqual([id])
})

it('leaves a thread unarchived, or archived again, after the person confirmed', async () => {
  const f = fixture()
  const unarchived = await f.archived('Back')
  const again = await f.archived('Again')
  const gone = await f.archived('Gone')
  const confirmed = f.refs()
  f.workspace.setArchived(unarchived, false)
  f.workspace.setArchived(again, false)
  await new Promise((resolve) => setTimeout(resolve, 5))
  f.workspace.setArchived(again, true)
  f.call('tasks.deleteArchived', confirmed)
  expect(await f.finished()).toMatchObject({ deleted: 1, left: 2 })
  expect(f.remaining().sort()).toEqual([unarchived, again].sort())
  expect(f.remaining()).not.toContain(gone)
})

it('leaves a thread unarchived while its agents were stopping', async () => {
  const f = fixture()
  const id = await f.archived('Late')
  f.sessions.set(id, { id: 's', state: 'idle', parentId: null })
  f.agents.stopAndWait.mockImplementation(async () => {
    f.workspace.setArchived(id, false)
  })
  f.call('tasks.deleteArchived', f.refs())
  expect(await f.finished()).toMatchObject({ deleted: 0, left: 1 })
  expect(f.remaining()).toEqual([id])
})

it('carries on past a failure, and takes threads added while it runs', async () => {
  const f = fixture()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  await f.archived('One')
  await f.archived('Two')
  vi.spyOn(f.workspace, 'deleteTask').mockRejectedValueOnce(new Error('Disk full'))
  const first = f.refs()
  f.call('tasks.deleteArchived', first)
  await f.archived('Three')
  f.call('tasks.deleteArchived', f.refs())
  expect(await f.finished()).toMatchObject({ total: 3, deleted: 2, kept: { refused: 1 } })
  expect(f.remaining()).toHaveLength(1)
})

it('is refused to view-only devices and paired hosts, as deleting one thread is', () => {
  for (const method of ['tasks.delete', 'tasks.archivedRefs', 'tasks.deleteArchived', 'tasks.archivedDeletion']) {
    expect(deviceMayInvoke({ role: 'viewer' } as DeviceInfo, method)).toBe(false)
    expect(deviceMayInvoke({ role: 'owner', kind: 'host' } as DeviceInfo, method)).toBe(false)
    expect(deviceMayInvoke({ role: 'owner' } as DeviceInfo, method)).toBe(true)
  }
})
