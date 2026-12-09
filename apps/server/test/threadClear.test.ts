import { describe, expect, it, vi } from 'vitest'
import { isClearCommand, ThreadClear } from '../src/background/threadClear'

type Session = { id: string; taskId: string; parentId?: string; settings: object }

function setup(sessions: Session[], events = 3, clearInto = vi.fn(async () => {})) {
  const tasks = new Map([['t1', { id: 't1', title: 'Fix login', projectId: 'p1' }]])
  const workspace = {
    getTask: (id: string) => tasks.get(id)!,
    createTask: vi.fn(async (input: { projectId: string; title: string }) => {
      const task = { id: `t${tasks.size + 1}`, ...input }
      tasks.set(task.id, task)
      return task
    }),
    renameTask: vi.fn(),
    setArchived: vi.fn(),
    deleteTask: vi.fn(async () => {}),
    agentScope: () => ({ cwd: '/repo' }),
  }
  const agents = {
    list: (taskId: string) => sessions.filter((session) => session.taskId === taskId),
    eventCount: () => events,
    openIdle: vi.fn((taskId: string) => ({ id: `s-${taskId}` })),
    clearInto,
    get: (id: string) => sessions.find((session) => session.id === id)!,
  }
  const changed = vi.fn()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- hand-built fakes of the parts ThreadClear reads
  const clear = new ThreadClear(workspace as any, agents as any, changed)
  return { clear, workspace, agents, changed }
}

describe('ThreadClear', () => {
  it('reads /clear alone, also with Ramu context after it, and nothing longer', () => {
    expect(isClearCommand(' /clear ')).toBe(true)
    expect(isClearCommand('/CLEAR\n\n<ramu-context>project</ramu-context>')).toBe(true)
    expect(isClearCommand('/clear the cache')).toBe(false)
    expect(isClearCommand('please /clear')).toBe(false)
  })

  it('moves the conversation to an archived thread named after the original and its date', async () => {
    const { clear, workspace, agents, changed } = setup([{ id: 's1', taskId: 't1', settings: {} }])
    const result = await clear.clear('t1', new Date('2026-12-09T10:00:00Z'))
    expect(result).toEqual({ cleared: true, archiveTaskId: 't2' })
    expect(workspace.createTask).toHaveBeenCalledWith({
      projectId: 'p1',
      title: 'Fix login · cleared 2026-12-09',
      mode: 'current',
    })
    expect(agents.clearInto).toHaveBeenCalledWith('s1', 's-t2')
    expect(workspace.setArchived).toHaveBeenCalledWith('t2', true)
    expect(changed).toHaveBeenCalledOnce()
  })

  it('has nothing to clear in a thread with no conversation yet', async () => {
    const { clear, workspace } = setup([{ id: 's1', taskId: 't1', settings: {} }], 0)
    expect(await clear.clear('t1')).toEqual({ cleared: false })
    expect(workspace.createTask).not.toHaveBeenCalled()
  })

  it('removes the archive copy again when moving the conversation fails', async () => {
    const failing = vi.fn(async () => {
      throw new Error('busy')
    })
    const { clear, workspace } = setup([{ id: 's1', taskId: 't1', settings: {} }], 3, failing)
    await expect(clear.clear('t1')).rejects.toThrow('busy')
    expect(workspace.deleteTask).toHaveBeenCalledWith('t2', false, { remember: false })
    expect(workspace.setArchived).not.toHaveBeenCalled()
  })

  it('takes /clear sent to a thread and leaves a helper’s message to its agent', () => {
    const { clear } = setup([
      { id: 's1', taskId: 't1', settings: {} },
      { id: 'h1', taskId: 't1', parentId: 's1', settings: {} },
    ])
    const failed = vi.fn()
    expect(clear.command('s1', '/clear', failed)).toBe(true)
    expect(clear.command('h1', '/clear', failed)).toBe(false)
    expect(clear.command('s1', 'hello', failed)).toBe(false)
  })
})
