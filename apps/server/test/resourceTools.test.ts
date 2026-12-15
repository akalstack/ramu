import { describe, expect, it, vi } from 'vitest'
import type { ResourceSnapshot } from '@ramu/shared/resources'
import type { ThreadServer } from '@ramu/shared/servers'
import type { AgentSessionInfo, Task } from '@ramu/shared/types'
import { ResourceTools, type ResourceToolDeps } from '../src/agent/resourceTools'

const MB = 1024 * 1024

const task = (id: string, extra: Partial<Task> = {}) =>
  ({ id, title: `Thread ${id}`, projectId: 'shop', status: 'idle', kind: 'thread', ...extra }) as unknown as Task

const tasks: Record<string, Task> = {
  chat: task('chat', { projectId: 'no-project', title: 'Ramu' }),
  mine: task('mine'),
  followed: task('followed'),
  stranger: task('stranger', { projectId: 'blog' }),
  sibling: task('sibling'),
}

const session = (id: string, taskId: string, state: AgentSessionInfo['state'], parentId?: string) =>
  ({ id, taskId, state, ...(parentId ? { parentId } : {}) }) as unknown as AgentSessionInfo

function setup(states: Record<string, AgentSessionInfo['state']> = {}) {
  const sessions = [
    session('s-chat', 'chat', 'running'),
    session('s-mine', 'mine', states.mine ?? 'idle'),
    session('s-followed', 'followed', states.followed ?? 'idle'),
    session('s-stranger', 'stranger', states.stranger ?? 'idle'),
    session('s-sibling', 'sibling', states.sibling ?? 'running'),
  ]
  let live = new Set(['mine', 'followed', 'stranger', 'sibling'])
  const thread = (taskId: string) => ({
    taskId,
    rssBytes: 300 * MB,
    cpu: 20,
    idle: sessions.find((entry) => entry.taskId === taskId)?.state === 'idle',
    items: [
      { kind: 'agent' as const, id: `s-${taskId}`, name: 'claude', rssBytes: 200 * MB },
      { kind: 'command' as const, id: `cmd-${taskId}`, name: 'pnpm dev', rssBytes: 100 * MB },
      { kind: 'terminal' as const, id: `term-${taskId}`, name: 'zsh', rssBytes: 0 },
    ],
  })
  const snapshot = vi.fn(async (): Promise<ResourceSnapshot> => ({
    memory: { totalBytes: 16 * 1024 * MB, availableBytes: 4 * 1024 * MB },
    threads: [...live].map(thread),
    ramuBytes: 500 * MB,
    cores: 8,
    room: {
      agents: 6,
      devices: 0,
      heavyCommands: 0,
      servers: 0,
      used: 6,
      limit: 6,
      automatic: true,
      waiting: [
        { taskId: 'stranger', title: 'Thread stranger', position: 1, why: 'agents' },
        { taskId: 'sibling', title: 'Thread sibling', position: 2, why: 'agents' },
      ],
    },
  }))
  const servers: ThreadServer[] = [
    {
      taskId: 'mine',
      port: 5173,
      pid: 4242,
      host: '127.0.0.1',
      process: 'node',
      web: true,
      owner: { kind: 'command', id: 'cmd-mine', name: 'pnpm dev' },
      orphaned: false,
    },
  ]
  const stopIdleAgents = vi.fn(async (ids: string[]) => {
    live = new Set([...live].filter((id) => !ids.includes(id)))
    return { stopped: ids, failed: [] as { taskId: string; why: string }[] }
  })
  const deps: ResourceToolDeps = {
    snapshot,
    host: () => ({ memory: null, low: null }),
    servers: async () => servers,
    stopServer: vi.fn(async () => {}),
    stopDaemons: vi.fn(async () => ({ stopped: 0, busy: 0 })),
    stopIdleAgents,
    stopAgent: vi.fn(async () => {}),
    stopCommand: vi.fn(),
    closeTerminal: vi.fn(),
    stopDevice: vi.fn(async () => {}),
    sessions: () => sessions,
    task: (id) => {
      const found = tasks[id]
      if (!found) throw new Error('no task')
      return found
    },
    projectName: (id) => (id === 'shop' ? 'Shop' : 'Blog'),
    related: (id) =>
      id === 'chat'
        ? [
            { taskId: 'mine', relation: 'started' },
            { taskId: 'followed', relation: 'following' },
          ]
        : id === 'mine'
          ? [{ taskId: 'chat', relation: 'starter' }]
          : [],
    // `mine` is a read-only thread here, so it shows what a thread that manages no others may do.
    manages: (id) => id !== 'mine',
    ownedByHost: (_device, id) => id === 'mine',
    hostName: () => 'Studio',
    remotes: () => [],
    remote: vi.fn(),
  }
  const ask = vi.fn(async (_detail: string, _signal?: AbortSignal) => true)
  return { tools: new ResourceTools(deps), deps, ask, stopIdleAgents }
}

describe('resources_free', () => {
  it('lets a thread stop idle agents of threads it started or follows without asking', async () => {
    const { tools, ask, stopIdleAgents } = setup()
    const result = await tools.free('chat', { action: 'idle_agents', threadIds: ['mine', 'followed'] }, ask)
    expect(ask).not.toHaveBeenCalled()
    expect(stopIdleAgents).toHaveBeenCalledWith(['mine', 'followed'])
    expect(result.stopped.map((entry) => entry.threadId)).toEqual(['mine', 'followed'])
    expect(result.freed).toBe('600 MB')
  })

  it('asks the person before a thread stops one it neither started nor follows', async () => {
    const { tools, ask } = setup()
    await tools.free('chat', { action: 'idle_agents' }, ask)
    expect(ask).toHaveBeenCalledOnce()
    expect(ask.mock.calls[0]![0]).toContain('Thread stranger')
    expect(ask.mock.calls[0]![0]).not.toContain('Thread mine')
  })

  it('stops nothing when the person declines', async () => {
    const { tools, ask, stopIdleAgents } = setup()
    ask.mockResolvedValueOnce(false)
    await expect(tools.free('chat', { action: 'agent', threadId: 'stranger' }, ask)).rejects.toThrow(/declined/)
    expect(stopIdleAgents).not.toHaveBeenCalled()
  })

  it('never stops a working turn without approval, even in a thread it started', async () => {
    const { tools, ask, deps } = setup({ mine: 'running' })
    ask.mockResolvedValueOnce(false)
    await expect(tools.free('chat', { action: 'agent', threadId: 'mine' }, ask)).rejects.toThrow(/declined/)
    expect(ask.mock.calls[0]![0]).toMatch(/middle of its turn/)
    expect(deps.stopAgent).not.toHaveBeenCalled()
  })

  it('lets a read-only thread stop only its own processes and servers', async () => {
    const { tools, ask, deps } = setup()
    await expect(tools.free('mine', { action: 'servers', threadId: 'sibling' }, ask)).rejects.toThrow(/only its own/)
    await expect(tools.free('mine', { action: 'idle_agents' }, ask)).rejects.toThrow(/read-only thread does not stop/)
    const result = await tools.free('mine', { action: 'servers', threadId: 'mine' }, ask)
    expect(ask).not.toHaveBeenCalled()
    expect(deps.stopServer).toHaveBeenCalledWith('mine', 4242, 5173)
    expect(result.stopped[0]!.what).toBe('node on port 5173')
    await tools.free('mine', { action: 'process', threadId: 'mine', processId: 'cmd-mine' }, ask)
    expect(deps.stopCommand).toHaveBeenCalledWith('mine', 'cmd-mine')
  })

  it('refuses a process Ramu did not start, and its own agent', async () => {
    const { tools, ask, deps } = setup()
    await expect(tools.free('mine', { action: 'process', threadId: 'mine', processId: '999' }, ask)).rejects.toThrow(
      /not a process Ramu started/,
    )
    await expect(tools.free('mine', { action: 'process', threadId: 'mine', processId: 's-mine' }, ask)).rejects.toThrow(
      /your own agent/,
    )
    expect(deps.stopServer).not.toHaveBeenCalled()
    expect(deps.stopAgent).not.toHaveBeenCalled()
  })

  it("asks before closing a terminal the person opened, even in the thread's own work", async () => {
    const { tools, ask, deps } = setup()
    await tools.free('mine', { action: 'process', threadId: 'mine', processId: 'term-mine' }, ask)
    expect(ask).toHaveBeenCalledOnce()
    expect(deps.closeTerminal).toHaveBeenCalledWith('term-mine')
  })
})

describe('resources_status', () => {
  it('shows a managing thread every thread, with what waiting threads need', async () => {
    const { tools } = setup()
    const { hosts } = await tools.status('chat', {})
    const host = hosts[0] as ReturnType<typeof Object>
    expect(host).toMatchObject({ host: 'Studio', current: true, memory: { free: '4.0 GB' } })
    const report = host as { threads: { threadId: string }[]; room: { waiting: { needs: string }[] } }
    expect(report.threads).toHaveLength(4)
    expect(report.room.waiting[0]!.needs).toMatch(/^room for 1 more agent/)
    expect(report.room.waiting[1]!.needs).toMatch(/^room for 2 more agents/)
  })

  it('shows a read-only thread its own and related threads, adding up the rest without naming them', async () => {
    const { tools } = setup()
    const { hosts } = await tools.status('mine', {})
    const report = hosts[0] as {
      threads: { threadId: string }[]
      otherThreads?: { count: number }
      room: { waiting: unknown[]; otherWaiting?: number }
    }
    expect(report.threads.map((entry) => entry.threadId).sort()).toEqual(['followed', 'mine', 'sibling'])
    expect(report.otherThreads?.count).toBe(1)
    expect(report.room.otherWaiting).toBe(1)
    expect(JSON.stringify(report)).not.toContain('stranger')
  })

  it('lists processes and servers only on request, never with a command line', async () => {
    const { tools } = setup()
    const summary = (await tools.status('chat', {})).hosts[0] as { threads: { processes: unknown }[] }
    expect(typeof summary.threads[0]!.processes).toBe('number')
    const one = (await tools.status('chat', { threadId: 'mine' })).hosts[0] as {
      threads: { processes: { id: string; name: string }[]; servers: { pid: number; url?: string }[] }[]
    }
    expect(one.threads).toHaveLength(1)
    expect(one.threads[0]!.processes.map((entry) => entry.id)).toContain('cmd-mine')
    expect(one.threads[0]!.servers[0]).toMatchObject({ pid: 4242, url: 'http://localhost:5173' })
  })

  it('gives a paired host only the threads it started here', async () => {
    const { tools } = setup()
    const report = (await tools.forHost('device', {})) as { threads: { threadId: string }[]; current?: boolean }
    expect(report.threads.map((entry) => entry.threadId)).toEqual(['mine'])
    expect(report.current).toBeUndefined()
  })
})
