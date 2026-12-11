import { describe, expect, it, vi } from 'vitest'
import { isClearCommand, ThreadClear } from '../src/background/threadClear'

type Session = { id: string; taskId: string; parentId?: string; settings: object }

function setup(
  sessions: Session[],
  events = 3,
  clearInto = vi.fn(async () => {}),
  chats: string[] = [],
  conversations: string[] = [],
) {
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
    setAppState: vi.fn(),
  }
  const agents = {
    list: (taskId: string) => sessions.filter((session) => session.taskId === taskId),
    eventCount: () => events,
    openIdle: vi.fn((taskId: string) => ({ id: `s-${taskId}` })),
    clearInto,
    clearInPlace: vi.fn(async () => ['attachment-1']),
    get: (id: string) => sessions.find((session) => session.id === id)!,
  }
  const changed = vi.fn()
  const removeAttachment = vi.fn()
  const clear = new ThreadClear(workspace as any, agents as any, changed, (taskId) => chats.includes(taskId), {
    isConversation: (taskId) => conversations.includes(taskId),
    removeAttachment,
  })
  return { clear, workspace, agents, changed, removeAttachment }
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
    expect(workspace.setArchived).toHaveBeenCalledWith('t2', true, { kind: 'ramu' })
    expect(changed).toHaveBeenCalledOnce()
  })

  it('deletes a chat’s conversation in place, with the attachments only it used, instead of archiving it', async () => {
    const { clear, workspace, agents, changed, removeAttachment } = setup(
      [{ id: 's1', taskId: 't1', settings: {} }],
      3,
      undefined,
      [],
      ['t1'],
    )
    const at = new Date('2026-12-09T10:00:00Z')
    expect(await clear.clear('t1', at)).toEqual({ cleared: true })
    expect(agents.clearInPlace).toHaveBeenCalledWith('s1')
    expect(removeAttachment).toHaveBeenCalledWith('attachment-1')
    expect(workspace.createTask).not.toHaveBeenCalled()
    expect(agents.clearInto).not.toHaveBeenCalled()
    // The chat's work note lists work from here on.
    expect(workspace.setAppState).toHaveBeenCalledWith('chat-cleared:t1', at.getTime())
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

  it('takes /new and /reset as /clear in a chat inside the app, and leaves them to other threads’ agents', () => {
    const { clear } = setup(
      [
        { id: 's1', taskId: 't1', settings: {} },
        { id: 's2', taskId: 't2', settings: {} },
      ],
      3,
      vi.fn(async () => {}),
      ['t2'],
    )
    const failed = vi.fn()
    expect(clear.command('s2', '/new', failed)).toBe(true)
    expect(clear.command('s2', ' /RESET ', failed)).toBe(true)
    expect(clear.command('s2', '/new chat please', failed)).toBe(false)
    expect(clear.command('s1', '/new', failed)).toBe(false)
    expect(clear.command('s1', '/reset', failed)).toBe(false)
  })
})
