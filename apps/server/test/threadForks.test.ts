import { describe, expect, it, vi } from 'vitest'
import { parseThreadReference } from '@ramu/shared/chat/chatReferences'
import { splitHiddenContext, visibleMessage } from '@ramu/shared/chat/visibleMessage'
import type { AgentEvent, AgentSessionInfo, Task } from '@ramu/shared/types'
import { ThreadForks, type ThreadForksHost } from '../src/background/threadForks'
import { registerThreadForkHandlers } from '../src/ipc/handlers/threadForks'
import type { HandlerContext } from '../src/ipc/types'

type Session = Pick<AgentSessionInfo, 'id' | 'taskId' | 'state' | 'provider' | 'settings'> &
  Partial<Pick<AgentSessionInfo, 'parentId' | 'providerSessionId'>>

const claudeEvents: AgentEvent[] = [
  { kind: 'init', model: 'opus', cwd: '/repo', providerSessionId: 'claude-1' },
  { kind: 'user', text: 'Add due dates' },
  { kind: 'tool-use', toolUseId: 't1', name: 'Bash', summary: 'ls' },
  { kind: 'text', text: 'Added due dates as strings.', messageId: 'claude:abc-123:0' },
  { kind: 'user', text: 'Now use Date' },
  { kind: 'text', text: 'Switched to Date.', messageId: 'claude:def-456:0' },
]

function setup(
  options: {
    tasks?: Partial<Task>[]
    sessions?: Session[]
    events?: Record<string, AgentEvent[]>
    startError?: string
  } = {},
) {
  const tasks = new Map(
    (
      options.tasks ?? [
        { id: 'source', title: 'Due dates', projectId: 'p1', mode: 'current', workspaceId: null, status: 'idle' },
      ]
    ).map((task) => [task.id!, task as Task]),
  )
  const sessions = options.sessions ?? [
    {
      id: 's1',
      taskId: 'source',
      state: 'idle',
      provider: 'claude-code',
      providerSessionId: 'claude-1',
      settings: { provider: 'claude-code', model: 'opus', accountId: 'work' },
    },
  ]
  const events = options.events ?? { s1: claudeEvents }
  const start = vi.fn(async () => [
    options.startError
      ? { error: options.startError }
      : { taskId: 'fork', sessionId: 'fs1', title: 'Fork: Due dates', projectName: 'Todo' },
  ])
  const submit = vi.fn(async () => ({ queued: true }))
  const deliver = vi.fn(async () => ({}))
  const invoke = vi.fn(async () => undefined)
  const host = {
    agents: {
      get: (id: string) => sessions.find((session) => session.id === id)!,
      list: (taskId: string) => sessions.filter((session) => session.taskId === taskId),
      events: (id: string) => events[id] ?? [],
      rowsOfKinds: (id: string, kinds: readonly string[]) =>
        (events[id] ?? []).flatMap((event, index) => (kinds.includes(event.kind) ? [{ seq: index + 1, event }] : [])),
      submit,
    },
    workspace: {
      getTask: (id: string) => {
        const task = tasks.get(id)
        if (!task) throw new Error('missing')
        return task
      },
      listProjects: () => [{ id: 'p1', name: 'Todo' }],
      listBindings: () => [{ taskBranch: 'fork-due-dates' }],
      getAppState: () => ({}),
    },
    threads: { start, depthOf: () => 0 },
    ship: { deliver },
    invoke,
  } as unknown as ThreadForksHost
  return { forks: new ThreadForks(host), start, submit, deliver, invoke }
}

/** Only the provider matters to forks; the rest of a session's settings are left out. */
const settingsOf = (provider: Session['provider']) => ({ provider }) as Session['settings']

const forkTask = (extra: Partial<Task> = {}): Partial<Task> => ({
  id: 'fork',
  title: 'Fork: Due dates',
  projectId: 'p1',
  mode: 'current',
  workspaceId: null,
  status: 'idle',
  startedFrom: { taskId: 'source', title: 'Due dates', groupId: 'fork:g1' },
  ...extra,
})

const mergeSetup = (fork: Partial<Task> = forkTask(), forkState: Session['state'] = 'idle') =>
  setup({
    tasks: [
      { id: 'source', title: 'Due dates', projectId: 'p1', mode: 'current', workspaceId: null, status: 'idle' },
      fork,
    ],
    sessions: [
      { id: 's1', taskId: 'source', state: 'idle', provider: 'claude-code', settings: settingsOf('claude-code') },
      { id: 'fs1', taskId: 'fork', state: forkState, provider: 'claude-code', settings: settingsOf('claude-code') },
    ],
    events: {
      fs1: [
        { kind: 'user', text: 'Try Date' },
        { kind: 'text', text: 'Date works; tests pass.' },
        { kind: 'text', text: 'helper aside', agentId: 'helper' },
      ],
    },
  })

describe('ThreadForks.fork', () => {
  it('starts a linked thread in the same checkout and model, forking the Claude session at the reply', async () => {
    const { forks, start } = setup()
    await forks.fork('s1', 4)
    const [[planned, startOptions]] = start.mock.calls as unknown as [
      [Record<string, unknown>[], Record<string, unknown>],
    ]
    expect(planned[0]!).toMatchObject({
      title: 'Fork: Due dates',
      projectId: 'p1',
      projectName: 'Todo',
      mode: 'current',
      workspaceId: null,
      fork: { provider: 'claude-code', accountId: 'work', providerSessionId: 'claude-1', at: 'abc-123' },
    })
    // The native fork already carries the conversation, so its prompt has no brief.
    expect((planned[0]!.fork as { prompt: string }).prompt).not.toContain('<ramu-context>')
    // The planned prompt is the fallback when the native fork cannot be used, so it has the brief, up to the reply.
    const hidden = splitHiddenContext(planned[0]!.prompt as string).hidden
    expect(hidden).toContain('ASSISTANT: Added due dates as strings.')
    expect(hidden).not.toContain('Switched to Date')
    expect(visibleMessage(planned[0]!.prompt as string)).toContain('fork of the thread "Due dates"')
    expect(startOptions).toMatchObject({
      source: { taskId: 'source', sessionId: null },
      settings: { provider: 'claude-code', model: 'opus' },
      depth: 0,
      personsBrief: true,
    })
    expect(startOptions.groupId).toMatch(/^fork:/)
  })

  it('starts from the brief when the reply was written in an earlier provider session', async () => {
    const events: AgentEvent[] = [
      ...claudeEvents,
      { kind: 'init', model: 'opus', cwd: '/repo', providerSessionId: 'claude-2' },
      { kind: 'text', text: 'Fresh start.', messageId: 'claude:ghi-789:0' },
    ]
    const sessions: Session[] = [
      {
        id: 's1',
        taskId: 'source',
        state: 'idle',
        provider: 'claude-code',
        providerSessionId: 'claude-2',
        settings: settingsOf('claude-code'),
      },
    ]
    const { forks, start } = setup({ sessions, events: { s1: events } })
    await forks.fork('s1', 4)
    const [[planned]] = start.mock.calls as unknown as [[Record<string, unknown>[]]]
    expect(planned[0]!.fork).toBeUndefined()
    expect(planned[0]!.prompt).toContain('<forked-conversation>')
  })

  it('starts other providers from the brief', async () => {
    const sessions: Session[] = [
      {
        id: 's1',
        taskId: 'source',
        state: 'idle',
        provider: 'codex',
        providerSessionId: 'thread-1',
        settings: settingsOf('codex'),
      },
    ]
    const { forks, start } = setup({ sessions })
    await forks.fork('s1', 4)
    const [[planned, startOptions]] = start.mock.calls as unknown as [
      [Record<string, unknown>[], Record<string, unknown>],
    ]
    expect(planned[0]!.fork).toBeUndefined()
    expect(planned[0]!.prompt).toContain('<forked-conversation>')
    expect(startOptions.settings).toEqual({ provider: 'codex' })
  })

  it('refuses a position that is not a reply, a helper’s session and a failed start', async () => {
    await expect(setup().forks.fork('s1', 3)).rejects.toThrow('no longer in this thread')
    await expect(setup().forks.fork('s1', 99)).rejects.toThrow('no longer in this thread')
    const helper = setup({
      sessions: [
        { id: 'h1', taskId: 'source', parentId: 's1', state: 'idle', provider: 'claude-code', settings: {} },
      ] as Session[],
    })
    await expect(helper.forks.fork('h1', 4)).rejects.toThrow('not in a helper')
    await expect(setup({ startError: 'Project is gone' }).forks.fork('s1', 4)).rejects.toThrow('Project is gone')
  })
})

describe('ThreadForks.mergeBack', () => {
  it('sends the thread the fork’s latest reply with a link, and marks the fork done', async () => {
    const { forks, submit, invoke, deliver } = mergeSetup()
    const result = await forks.mergeBack('fork', { done: true })
    expect(result).toEqual({ threadId: 'source', delivering: false, done: true })
    const [[target, text, mode, , , , origin]] = submit.mock.calls as unknown as [
      [string, string, string, unknown, unknown, unknown, Record<string, string>],
    ]
    expect(target).toBe('s1')
    expect(mode).toBe('queue')
    expect(text).toContain('<fork-reply>\nDate works; tests pass.\n</fork-reply>')
    expect(text).not.toContain('helper aside')
    expect(text).toContain('already here')
    const link = /\((ramu-thread:[^)]+)\)/.exec(text)?.[1]
    expect(link && parseThreadReference(link)).toEqual({ taskId: 'fork', sessionId: 'fs1', seq: 2 })
    expect(origin).toEqual({
      kind: 'thread-message',
      taskId: 'fork',
      title: 'Fork: Due dates',
      detail: 'Date works; tests pass.',
    })
    expect(invoke).toHaveBeenCalledWith('tasks.done', ['fork', true])
    expect(deliver).not.toHaveBeenCalled()
  })

  it('leaves the fork open when asked, and when it is already done', async () => {
    const open = mergeSetup()
    expect((await open.forks.mergeBack('fork', {})).done).toBe(false)
    expect(open.invoke).not.toHaveBeenCalled()
    const finished = mergeSetup(forkTask({ doneAt: 1 }))
    expect((await finished.forks.mergeBack('fork', { done: true })).done).toBe(false)
    expect(finished.invoke).not.toHaveBeenCalled()
  })

  it('delivers a fork with its own worktree through Deliver and names its branch', async () => {
    const { forks, submit, deliver, invoke } = mergeSetup(forkTask({ mode: 'worktree', workspaceId: 'w-fork' }))
    const result = await forks.mergeBack('fork', { deliver: true, done: true })
    expect(deliver).toHaveBeenCalledWith('fork')
    expect(result).toEqual({ threadId: 'source', delivering: true, done: false })
    const text = (submit.mock.calls[0] as unknown as [string, string])[1]
    expect(text).toContain('`fork-due-dates`')
    expect(text).toContain('Ramu is delivering them')
    expect(invoke).not.toHaveBeenCalled()
  })

  it('refuses what cannot be merged back', async () => {
    await expect(mergeSetup().forks.mergeBack('fork', { deliver: true })).rejects.toThrow('same checkout')
    await expect(mergeSetup(forkTask(), 'running').forks.mergeBack('fork', {})).rejects.toThrow('still working')
    await expect(
      mergeSetup(forkTask({ startedFrom: { taskId: 'source', title: 'Due dates', groupId: 'g1' } })).forks.mergeBack(
        'fork',
        {},
      ),
    ).rejects.toThrow('Only a fork')
    await expect(
      mergeSetup(forkTask({ startedFrom: { taskId: 'gone', title: 'Gone', groupId: 'fork:g1' } })).forks.mergeBack(
        'fork',
        {},
      ),
    ).rejects.toThrow('is gone')
  })
})

describe('fork handlers', () => {
  const handlers = (threadForks?: Partial<ThreadForks>) =>
    registerThreadForkHandlers({ threadForks } as unknown as HandlerContext)

  it('bounds their input', () => {
    const methods = handlers({})
    expect(methods['threads.fork']!.args.safeParse(['s1', 4]).success).toBe(true)
    expect(methods['threads.fork']!.args.safeParse(['s1', 0]).success).toBe(false)
    expect(methods['threads.fork']!.args.safeParse(['s1', 1.5]).success).toBe(false)
    expect(methods['threads.mergeBack']!.args.safeParse(['t1', { done: true }]).success).toBe(true)
    expect(methods['threads.mergeBack']!.args.safeParse(['t1', { done: true, force: true }]).success).toBe(false)
  })

  it('asks for an update on a host without forks', async () => {
    await expect(async () => handlers()['threads.fork']!.run('s1', 4)).rejects.toThrow('Update this host')
  })
})
