import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { withHiddenContext } from '@ramu/shared/chat/visibleMessage'
import { NO_PROJECT, type AgentEvent } from '@ramu/shared/types'
import { openDb } from '../src/db'
import { registerWorkspaceHandlers } from '../src/ipc/handlers/workspace'
import { KeyedLock } from '../src/ipc/keyedLock'
import type { HandlerContext } from '../src/ipc/types'
import { Workspace } from '../src/workspace/workspace'
import { markInAppChat } from '../src/workspace/channelThreads'

const cleanups: (() => void)[] = []
afterEach(() => cleanups.splice(0).forEach((close) => close()))

const file = { id: 'photo', name: 'crash.png', size: 5, mimeType: 'image/png', path: '/files/photo' }
const text = withHiddenContext('Sign in from the menu', 'src/login.ts')

async function setup() {
  const directory = mkdtempSync(join(tmpdir(), 'ramu-chosen-'))
  const db = openDb(join(directory, 'test.sqlite'))
  cleanups.push(() => {
    db.close()
    rmSync(directory, { recursive: true, force: true })
  })
  const workspace = new Workspace(db, join(directory, 'worktrees'))
  const project = await workspace.createTask({ projectId: NO_PROJECT, title: 'Sign in', mode: 'current' })
  markInAppChat(db, project.id, 'Project')
  const thread = await workspace.createTask({ projectId: NO_PROJECT, title: 'Thread', mode: 'current' })
  const first: AgentEvent = { kind: 'user', text, attachments: [file] }
  const agents = {
    list: vi.fn((taskId: string) => (taskId === project.id ? [{ id: 'session' }] : [])),
    eventsOfKinds: vi.fn(() => [first]),
    stopAndWait: vi.fn(async () => {}),
    expireRequests: vi.fn(),
    recordProjectChosen: vi.fn(),
  }
  const terminals = {
    withTaskRemoval: (_ids: string[], run: () => Promise<void>) => run(),
    reviewRemoval() {},
    stopForRemoval: async () => {},
    closeTask() {},
  }
  const table = registerWorkspaceHandlers({
    workspace,
    terminals,
    agents,
    lock: new KeyedLock(),
    host: {},
    watchers: { release() {} },
  } as unknown as HandlerContext)
  const call = async (method: 'chats.useOne' | 'chats.chosen', ...args: unknown[]) => {
    const { args: schema, run } = table[method]!
    return run(...(schema.parse(args) as unknown[]))
  }
  return { workspace, project, thread, agents, call }
}

it('gives the first message back with its files and removes the project', async () => {
  const { workspace, project, agents, call } = await setup()
  await expect(call('chats.useOne', project.id)).resolves.toEqual({ text, attachments: [file] })
  expect(agents.stopAndWait).toHaveBeenCalledWith('session')
  expect(workspace.listTasks().some((task) => task.id === project.id)).toBe(false)
})

it('keeps a project that has started a thread, and never takes an ordinary thread for one', async () => {
  const { workspace, project, thread, call } = await setup()
  await expect(call('chats.useOne', thread.id)).rejects.toThrow('That is not a project.')
  await expect(
    call('chats.chosen', thread.id, [
      { id: 'a', name: 'a' },
      { id: 'b', name: 'b' },
    ]),
  ).rejects.toThrow('That is not a project.')
  vi.spyOn(workspace, 'listTasks').mockReturnValue([{ ...thread, reportsTo: project.id }])
  await expect(call('chats.useOne', project.id)).rejects.toThrow('already started a thread')
})
