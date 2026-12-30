import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { NO_PROJECT } from '@ramu/shared/types'
import { openDb } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import { TerminalService } from '../src/workspace/pty'
import { SqliteBackgroundTerminalHistory } from '../src/workspace/backgroundTerminalHistory'
import { registerWorkspaceHandlers } from '../src/ipc/handlers/workspace'
import { KeyedLock } from '../src/ipc/keyedLock'
import type { HandlerContext } from '../src/ipc/types'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const close of cleanups.splice(0).reverse()) close()
})
/** Work a thread action set off once it answered. */
const afterAnswer = () => new Promise((resolve) => setImmediate(resolve))
const until = async (check: () => boolean) => {
  const end = Date.now() + 8000
  while (!check()) {
    if (Date.now() > end) throw new Error('Timed out')
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

it('gives back what a thread holds when it is marked done, and leaves other threads alone', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ramu-done-'))
  const db = openDb(join(directory, 'test.sqlite'))
  const workspace = new Workspace(db, join(directory, 'worktrees'))
  const task = await workspace.createTask({ projectId: NO_PROJECT, title: 'Finished', mode: 'current' })
  const other = await workspace.createTask({ projectId: NO_PROJECT, title: 'Still going', mode: 'current' })
  const terminals = new TerminalService(
    () => {},
    () => {},
    () => {},
    new SqliteBackgroundTerminalHistory(db),
  )
  cleanups.push(() => {
    terminals.closeAll()
    db.close()
    rmSync(directory, { recursive: true, force: true })
  })
  const agents = {
    list: vi.fn(() => [
      { id: 'main', state: 'idle' },
      { id: 'helper', parentId: 'main', state: 'running' },
      { id: 'finished-helper', parentId: 'main', state: 'idle' },
    ]),
    holdThread: vi.fn(),
    releaseIdle: vi.fn(),
    reopenThread: vi.fn(),
    stopAndWait: vi.fn(async () => {}),
    expireRequests: vi.fn(),
  }
  const computer = { revoke: vi.fn(), session: vi.fn(() => null) }
  const testDevices = { releaseThread: vi.fn(async () => {}) }
  const watchers = { release: vi.fn() }
  const browser = {
    isReady: () => true,
    view: vi.fn(async (_thread: string, command: { kind: string }) =>
      command.kind === 'list' ? [{ id: 'tab-1' }, { id: 'tab-2' }] : undefined,
    ),
  }
  const hostBrowser = { closeThread: vi.fn(), threadTabs: vi.fn(() => 1) }
  const agentItem = { kind: 'agent' as const, id: 'main', name: 'Agent' }
  // One server the agent left behind with nohup, and a Gradle daemon on two ports, which is not asked about.
  const servers = {
    list: vi.fn(async () => [
      { pid: 41, port: 3000, owner: agentItem, orphaned: false },
      { pid: 42, port: 17038, owner: agentItem, orphaned: false, daemon: 'Gradle daemon' },
      { pid: 42, port: 17039, owner: agentItem, orphaned: false, daemon: 'Gradle daemon' },
    ]),
    release: vi.fn(async () => 2),
  }
  const table = registerWorkspaceHandlers({
    workspace,
    terminals,
    agents,
    lock: new KeyedLock(),
    host: {},
    watchers,
    computer,
    testDevices,
    browser,
    hostBrowser,
    servers,
  } as unknown as HandlerContext)
  const server = terminals.launchBackground(task.id, null, tmpdir(), 'sleep 300')
  const unrelated = terminals.launchBackground(other.id, null, tmpdir(), 'sleep 300')

  // Tabs in the host's own browser count and close as well as the attached desktop's.
  expect(await table['tasks.doneImpact']!.run(task.id)).toMatchObject({ browserTabs: 3, servers: 1 })
  browser.view.mockClear()

  const done = table['tasks.done']!
  const answer = done.run(...done.args.parse([task.id, true]))

  // The answer carries the saved state before anything is stopped or given back; only the queue is held first.
  expect(answer).toMatchObject({ id: task.id, doneAt: expect.any(Number) })
  expect(agents.holdThread).toHaveBeenCalledWith(task.id)
  expect(agents.stopAndWait).not.toHaveBeenCalled()
  expect(computer.revoke).not.toHaveBeenCalled()
  expect(servers.release).not.toHaveBeenCalled()
  expect(terminals.inspectBackground(task.id, server.id).state).toBe('running')
  await afterAnswer()
  expect(agents.stopAndWait.mock.calls).toEqual([['helper']])
  expect(computer.revoke).toHaveBeenCalledWith(task.id)
  expect(testDevices.releaseThread).toHaveBeenCalledWith(task.id)
  expect(watchers.release).toHaveBeenCalledWith(task.id)
  await until(() => agents.releaseIdle.mock.calls.length > 0)
  expect(agents.releaseIdle).toHaveBeenCalledWith(task.id)
  expect(hostBrowser.closeThread).toHaveBeenCalledWith(task.id)
  expect(servers.release).toHaveBeenCalledWith(task.id)
  await until(() => browser.view.mock.calls.length === 3)
  expect(browser.view.mock.calls.slice(1).map(([, command]) => command)).toEqual([
    { kind: 'close', tabId: 'tab-1' },
    { kind: 'close', tabId: 'tab-2' },
  ])
  await until(() => terminals.inspectBackground(task.id, server.id).state !== 'running')
  expect(terminals.inspectBackground(other.id, unrelated.id).state).toBe('running')

  // The agent's own turn is reported, and stops only when the person agreed to it.
  agents.list.mockReturnValue([{ id: 'main', state: 'running' }])
  agents.stopAndWait.mockClear()
  expect(await table['tasks.doneImpact']!.run(task.id)).toMatchObject({ turn: true, helpers: 0 })
  done.run(...done.args.parse([task.id, true]))
  await afterAnswer()
  expect(agents.stopAndWait).not.toHaveBeenCalled()
  done.run(...done.args.parse([task.id, true, true]))
  expect(agents.stopAndWait).not.toHaveBeenCalled()
  await afterAnswer()
  expect(agents.stopAndWait.mock.calls).toEqual([['main']])

  // Reopening gives nothing back by itself: the work starts what it needs again.
  agents.stopAndWait.mockClear()
  done.run(...done.args.parse([task.id, false]))
  // Its goal, closed with the thread, comes back paused.
  expect(agents.reopenThread).toHaveBeenCalledWith(task.id)
  await afterAnswer()
  expect(agents.stopAndWait).not.toHaveBeenCalled()

  // Undo right after Mark done: the thread is open again before the release runs, so nothing is stopped.
  done.run(...done.args.parse([task.id, true, true]))
  done.run(...done.args.parse([task.id, false]))
  computer.revoke.mockClear()
  await afterAnswer()
  expect(agents.stopAndWait).not.toHaveBeenCalled()
  expect(computer.revoke).not.toHaveBeenCalled()
})

it('answers archive with the saved thread and releases its watching after', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ramu-archive-'))
  const db = openDb(join(directory, 'test.sqlite'))
  const workspace = new Workspace(db, join(directory, 'worktrees'))
  cleanups.push(() => {
    db.close()
    rmSync(directory, { recursive: true, force: true })
  })
  const task = await workspace.createTask({ projectId: NO_PROJECT, title: 'Old', mode: 'current' })
  const watchers = { release: vi.fn() }
  const testDevices = { releaseThread: vi.fn(async () => {}) }
  const table = registerWorkspaceHandlers({
    workspace,
    agents: { list: () => [] },
    lock: new KeyedLock(),
    host: {},
    watchers,
    testDevices,
  } as unknown as HandlerContext)
  const archive = table['tasks.archive']!

  expect(archive.run(...archive.args.parse([task.id, true]))).toMatchObject({ id: task.id, status: 'archived' })
  expect(watchers.release).not.toHaveBeenCalled()
  await afterAnswer()
  expect(watchers.release).toHaveBeenCalledWith(task.id)
  expect(testDevices.releaseThread).toHaveBeenCalledWith(task.id)

  expect(archive.run(...archive.args.parse([task.id, false]))).toMatchObject({ id: task.id, status: 'idle' })
  // Unarchiving a thread that is not archived answers with it as it is.
  workspace.setTaskStatus(task.id, 'needs-input')
  expect(archive.run(...archive.args.parse([task.id, false]))).toMatchObject({ status: 'needs-input' })
})

it('takes back the pause when archiving a thread fails, and archives nothing twice', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ramu-archive-'))
  const db = openDb(join(directory, 'test.sqlite'))
  const workspace = new Workspace(db, join(directory, 'worktrees'))
  cleanups.push(() => {
    db.close()
    rmSync(directory, { recursive: true, force: true })
  })
  const task = await workspace.createTask({ projectId: NO_PROJECT, title: 'Old', mode: 'current' })
  const routines = { pauseForArchive: vi.fn(), undoArchivePause: vi.fn(), forgetArchive: vi.fn() }
  const table = registerWorkspaceHandlers({
    workspace,
    routines,
    agents: { list: () => [] },
    lock: new KeyedLock(),
    host: {},
    watchers: { release: vi.fn() },
  } as unknown as HandlerContext)
  const call = (method: string) => table[method]!.run(...table[method]!.args.parse([task.id]))
  const refused = vi.spyOn(workspace, 'setArchived').mockImplementationOnce(() => {
    throw new Error('disk full')
  })
  expect(() => call('tasks.archivePausing')).toThrow('disk full')
  expect(routines.undoArchivePause).toHaveBeenCalledOnce()
  refused.mockRestore()

  expect(call('tasks.archivePausing')).toMatchObject({ status: 'archived' })
  call('tasks.archivePausing')
  expect(routines.pauseForArchive).toHaveBeenCalledTimes(2)
  expect(call('tasks.undoArchive')).toMatchObject({ status: 'idle' })
  expect(routines.undoArchivePause).toHaveBeenCalledTimes(2)
  // Unarchived some other way since: nothing is left to take back.
  call('tasks.undoArchive')
  expect(routines.undoArchivePause).toHaveBeenCalledTimes(2)
})

it('puts a thread whose next turn waited for room back in line when marking it done is undone', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ramu-done-'))
  const db = openDb(join(directory, 'test.sqlite'))
  const workspace = new Workspace(db, join(directory, 'worktrees'))
  const task = await workspace.createTask({ projectId: NO_PROJECT, title: 'Waiting', mode: 'current' })
  cleanups.push(() => {
    db.close()
    rmSync(directory, { recursive: true, force: true })
  })
  const agents = {
    list: vi.fn(() => [{ id: 'main', state: 'idle' }]),
    queuePaused: vi.fn(() => false),
    pausedMessages: () => null,
    resumeQueue: vi.fn(),
    holdThread: vi.fn(),
    releaseIdle: vi.fn(),
    reopenThread: vi.fn(),
  }
  const admission = { waiting: vi.fn(() => true), leave: vi.fn() }
  const table = registerWorkspaceHandlers({
    workspace,
    agents,
    admission,
    terminals: { listBackground: () => [], releaseTask: () => {} },
    lock: new KeyedLock(),
    host: {},
    watchers: { release: vi.fn() },
  } as unknown as HandlerContext)
  const done = table['tasks.done']!
  done.run(...done.args.parse([task.id, true]))
  expect(admission.leave).toHaveBeenCalledWith(task.id)
  expect(agents.resumeQueue).not.toHaveBeenCalled()
  done.run(...done.args.parse([task.id, false]))
  expect(agents.resumeQueue).toHaveBeenCalledWith('main')
})
