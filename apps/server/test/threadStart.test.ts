import { expect, it, vi } from 'vitest'
import { z } from 'zod'
import { registerThreadStartHandlers } from '../src/ipc/handlers/threadStart'
import type { MethodTable } from '../src/ipc/types'

function table(failAt?: 'create' | 'setup' | 'start') {
  const calls: string[] = []
  const base: MethodTable = {
    'tasks.create': {
      args: z.tuple([
        z.object({ projectId: z.string(), mode: z.enum(['current', 'worktree']) }),
        z.array(z.string()).optional(),
      ]),
      run: (input: { projectId: string }) => {
        calls.push('create')
        if (failAt === 'create') throw new Error('No such project')
        return { id: 'task-1', projectId: input.projectId }
      },
    },
    'tasks.setup': {
      args: z.tuple([z.string()]),
      run: (taskId: string) => {
        calls.push(`setup:${taskId}`)
        if (failAt === 'setup') throw new Error('Worktree failed')
      },
    },
    'agent.start': {
      args: z.tuple([
        z.string(),
        z.string().max(10),
        z.unknown().optional(),
        z.array(z.string()).optional(),
        z.unknown().optional(),
      ]),
      run: (taskId: string, prompt: string) => {
        calls.push(`start:${taskId}:${prompt}`)
        if (failAt === 'start') throw new Error('Provider unavailable')
        return { id: 'session-1' }
      },
    },
  }
  return {
    base,
    calls,
    run: (...args: unknown[]) => registerThreadStartHandlers(base)['thread.start']!.run(...args) as Promise<any>,
  }
}
const input = (mode: 'current' | 'worktree') => ({ projectId: 'p', mode, title: 'T' })

it('creates and starts a thread on the current checkout without a worktree setup', async () => {
  const { calls, run } = table()
  expect(await run(input('current'), undefined, 'Hi')).toEqual({
    task: { id: 'task-1', projectId: 'p' },
    session: { id: 'session-1' },
  })
  expect(calls).toEqual(['create', 'start:task-1:Hi'])
})

it('sets a new worktree up between creating the thread and starting the agent', async () => {
  const { calls, run } = table()
  await run(input('worktree'), ['plan'], 'Hi')
  expect(calls).toEqual(['create', 'setup:task-1', 'start:task-1:Hi'])
})

it('returns the thread with the error when setup or start fails, so the caller keeps it', async () => {
  for (const [failAt, message] of [
    ['setup', 'Worktree failed'],
    ['start', 'Provider unavailable'],
  ] as const) {
    const { run } = table(failAt)
    expect(await run(input('worktree'), undefined, 'Hi')).toEqual({
      task: { id: 'task-1', projectId: 'p' },
      session: null,
      error: message,
    })
  }
})

it('rejects before creating anything when the thread cannot be created or the start arguments are invalid', async () => {
  const failing = table('create')
  await expect(failing.run(input('current'), undefined, 'Hi')).rejects.toThrow('No such project')
  const { calls, run } = table()
  // A start the host would refuse is caught after the thread exists, and reported with it rather than lost.
  const result = await run(input('current'), undefined, 'x'.repeat(11))
  expect(result.session).toBeNull()
  expect(result.error).toBeTruthy()
  expect(calls).toEqual(['create'])
})

/** A table whose setup waits until `release` and then answers with `state`, to watch a begun thread from outside. */
function slowTable(state: 'ready' | 'failed' = 'ready', workspaceId?: string) {
  const calls: string[] = []
  let release!: () => void
  let gate = new Promise<void>((resolve) => (release = resolve))
  let setupState: 'ready' | 'failed' = state
  const base: MethodTable = {
    'tasks.create': {
      args: z.tuple([z.unknown(), z.unknown().optional()]),
      run: () => ({ id: 'task-1', workspaceId }),
    },
    'tasks.setup': {
      args: z.tuple([z.string()]),
      run: async () => {
        calls.push('setup')
        await gate
        return [{ setupState, ...(setupState === 'failed' ? { setupError: 'git fetch failed' } : {}) }]
      },
    },
    'agent.start': {
      args: z.tuple([z.string(), z.string(), z.unknown().optional(), z.unknown().optional(), z.unknown().optional()]),
      run: (taskId: string, prompt: string) => {
        calls.push(`start:${prompt}`)
        return { id: 'session-1' }
      },
    },
    'forge.linkPullRequest': {
      args: z.tuple([z.string(), z.string(), z.string(), z.string()]),
      run: (_task: string, _repo: string, url: string) => void calls.push(`link:${url}`),
    },
  }
  const changes: number[] = []
  const methods = registerThreadStartHandlers(base, () => changes.push(1))
  return {
    calls,
    methods,
    open: () => release(),
    nextSetup: (next: 'ready' | 'failed') => {
      setupState = next
      gate = Promise.resolve()
    },
    settle: () => new Promise((resolve) => setTimeout(resolve, 0)),
  }
}

it('answers with the thread before it is set up, then starts its agent and links it on the host', async () => {
  const t = slowTable()
  const link = { repoId: 'repo', url: 'https://bitbucket.org/ws/site/pull-requests/9', purpose: 'review' }
  const begun = (await t.methods['thread.begin']!.run(
    input('worktree'),
    undefined,
    'Review it',
    undefined,
    [],
    [],
    link,
  )) as {
    task: { id: string }
  }
  expect(begun.task.id).toBe('task-1')
  // The screen that asked can leave now: the thread lists, and its first message waits on the host.
  expect(t.methods['thread.pendingStart']!.run('task-1')).toMatchObject({ prompt: 'Review it', state: 'setting-up' })
  t.open()
  await t.settle()
  expect(t.calls).toEqual(['setup', 'start:Review it', `link:${link.url}`])
  expect(t.methods['thread.pendingStart']!.run('task-1')).toBeNull()
})

it('keeps the first message and the reason when setup fails, and Retry setup finishes the start', async () => {
  const t = slowTable('failed')
  await t.methods['thread.begin']!.run(input('worktree'), undefined, 'Review it')
  t.open()
  await t.settle()
  expect(t.methods['thread.pendingStart']!.run('task-1')).toMatchObject({
    prompt: 'Review it',
    state: 'failed',
    error: 'git fetch failed',
  })
  expect(t.calls).toEqual(['setup'])
  // The person fixes the remote and retries setup from the thread: the waiting message goes to its agent.
  t.nextSetup('ready')
  await t.methods['tasks.setup']!.run('task-1')
  await t.settle()
  expect(t.calls).toEqual(['setup', 'setup', 'start:Review it'])
  expect(t.methods['thread.pendingStart']!.run('task-1')).toBeNull()
})

it('tries a failed start again on request, and says why when it fails again', async () => {
  const t = slowTable('failed')
  await t.methods['thread.begin']!.run(input('worktree'), undefined, 'Review it')
  t.open()
  await t.settle()
  await expect(t.methods['thread.retryStart']!.run('task-1')).rejects.toThrow('git fetch failed')
  t.nextSetup('ready')
  await t.methods['thread.retryStart']!.run('task-1')
  expect(t.calls.at(-1)).toBe('start:Review it')
})

it('sets up a new worktree when the shared one was gone, and none when it is there', async () => {
  for (const [workspaceId, calls] of [
    ['shared', ['start:Go on']],
    ['new', ['setup', 'start:Go on']],
  ] as const) {
    const t = slowTable('ready', workspaceId)
    await t.methods['thread.begin']!.run({ ...input('worktree'), workspaceId: 'shared' }, undefined, 'Go on')
    t.open()
    await t.settle()
    expect(t.calls).toEqual(calls)
  }
})

it('refuses a message the agent would refuse before making a thread', async () => {
  const t = slowTable()
  await expect(t.methods['thread.begin']!.run(input('current'), undefined, 42)).rejects.toThrow()
  expect(t.calls).toEqual([])
})

it('opens a pull request in a thread at once and reads its description while the thread sets up', async () => {
  const calls: string[] = []
  let describe!: () => void
  const described = new Promise<void>((resolve) => (describe = resolve))
  const base: MethodTable = {
    'tasks.create': {
      args: z.tuple([
        z.object({ projectId: z.string(), mode: z.enum(['current', 'worktree']) }).passthrough(),
        z.unknown(),
      ]),
      run: (input: { checkout?: unknown }) => {
        calls.push(`create:${JSON.stringify(input.checkout)}`)
        return { id: 'task-2' }
      },
    },
    'tasks.setup': { args: z.tuple([z.string()]), run: (taskId: string) => void calls.push(`setup:${taskId}`) },
    'agent.start': {
      args: z.tuple([
        z.string(),
        z.string(),
        z.unknown().optional(),
        z.unknown().optional(),
        z.unknown().optional(),
        z.unknown().optional(),
      ]),
      run: (
        taskId: string,
        prompt: string,
        _settings?: unknown,
        _files?: unknown,
        _context?: unknown,
        from?: unknown,
      ) => {
        calls.push(`start:${taskId}:${prompt}`)
        // Ramu wrote the first message from the pull request, so it opens the thread as Ramu's.
        if (from)
          calls.push(`from:${(from as { kind: string; title: string }).kind}:${(from as { title: string }).title}`)
        return { id: 's' }
      },
    },
    'forge.pullRequestHandoff': {
      args: z.tuple([z.string(), z.string(), z.string(), z.string(), z.boolean().optional()]),
      run: async (_task: string, _repo: string, _url: string, _purpose: string, description = true) => {
        calls.push(`handoff:${description}`)
        if (description) await described
        return {
          existing: null,
          checkout: { repoId: 'r', branch: 'fix' },
          title: 'Review #4: Fix',
          prompt: description ? 'Review with body' : 'Review',
        }
      },
    },
    'forge.linkPullRequest': { args: z.tuple([]), run: () => void calls.push('link') },
  }
  const handlers = registerThreadStartHandlers(base)
  const url = 'https://github.com/o/r/pull/4'
  const began = await handlers['thread.beginPullRequest']!.run('t', 'r', url, 'review', 'p', {})
  // The thread exists before the service is asked for the description.
  expect(began).toEqual({ task: { id: 'task-2' } })
  expect(calls).toEqual(['handoff:false', 'create:{"repoId":"r","branch":"fix"}', 'handoff:true'])
  expect(await handlers['thread.pendingStart']!.run('task-2')).toMatchObject({ prompt: 'Review', state: 'setting-up' })
  describe()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(calls.slice(3)).toEqual([
    'setup:task-2',
    'start:task-2:Review with body',
    'from:ramu:Review the pull request {0}',
    'link',
  ])
})

it('opens the thread already on a pull request instead of making another', async () => {
  const base: MethodTable = {
    'tasks.create': { args: z.tuple([]), run: () => expect.unreachable() },
    'tasks.setup': { args: z.tuple([z.string()]), run: () => undefined },
    'agent.start': {
      args: z.tuple([z.string(), z.unknown(), z.unknown(), z.unknown(), z.unknown()]),
      run: () => undefined,
    },
    'forge.pullRequestHandoff': {
      args: z.tuple([z.string(), z.string(), z.string(), z.string(), z.boolean().optional()]),
      run: () => ({ existing: { taskId: 'old', title: 'Fix' }, checkout: null, title: '', prompt: '' }),
    },
  }
  const began = await registerThreadStartHandlers(base)['thread.beginPullRequest']!.run(
    't',
    'r',
    'https://github.com/o/r/pull/4',
    'work',
    'p',
  )
  expect(began).toEqual({ existing: 'old' })
})

it('reads the start of a thread an agent started, which has no start of its own here', async () => {
  const { base } = table()
  const start = { prompt: 'Review it', state: 'setting-up' as const, at: 1 }
  const methods = registerThreadStartHandlers(
    base,
    () => {},
    (taskId) => (taskId === 'agents' ? start : null),
  )
  expect(await methods['thread.pendingStart']!.run('agents')).toEqual(start)
  expect(await methods['thread.pendingStart']!.run('other')).toBeNull()
})

it('starts one thread for conflicts nobody is on, however often it is pressed', async () => {
  const { base, calls } = table()
  const url = 'https://github.com/o/r/pull/4'
  const started = vi.fn()
  const update = vi.fn(async () => ({
    start: { prompt: 'Resolve', title: 'T', projectId: 'p', checkout: { repoId: 'r', branch: 'b' }, files: 2, started },
  }))
  base['forge.updateBranch'] = { args: z.tuple([z.string(), z.string(), z.string()]), run: update }
  base['agent.start'] = { ...base['agent.start']!, args: z.array(z.unknown()) as never }
  const methods = registerThreadStartHandlers(base)
  const press = () => methods['forge.updateBranch']!.run('t', 'r', url, undefined)
  const results = await Promise.all([press(), press()])
  expect(results[0]).toEqual({ where: 'thread', taskId: 'task-1', title: 'T', conflicts: 2, pushed: false })
  expect(results[1]).toEqual(results[0])
  expect(update).toHaveBeenCalledTimes(1)
  expect(calls.filter((call) => call === 'create')).toHaveLength(1)
  expect(started).toHaveBeenCalledWith('task-1')
})

it('starts one thread for failing checks nobody is on, told what it is about', async () => {
  const { base } = table()
  const started = vi.fn()
  const fix = vi.fn(async () => ({
    start: { prompt: 'Fix', title: 'T', projectId: 'p', checkout: { repoId: 'r', branch: 'b' }, files: 0, started },
  }))
  const begin = vi.fn(async () => ({}))
  base['forge.fixChecks'] = { args: z.tuple([z.string(), z.string(), z.string()]), run: fix }
  base['agent.start'] = { args: z.array(z.unknown()) as never, run: begin }
  const methods = registerThreadStartHandlers(base)
  const press = () => methods['forge.fixChecks']!.run('t', 'r', 'https://github.com/o/r/pull/4', undefined)
  const [first] = await Promise.all([press(), press()])
  expect(first).toMatchObject({ where: 'thread', taskId: 'task-1' })
  expect(fix).toHaveBeenCalledTimes(1)
  expect(started).toHaveBeenCalledWith('task-1')
  await vi.waitFor(() => expect(begin).toHaveBeenCalled())
  expect(JSON.stringify(begin.mock.calls[0])).toContain('Failing checks on {0}')
})

it('passes on what an update that needs no new thread came to', async () => {
  const { base, calls } = table()
  const done = { where: 'checkout', taskId: null, conflicts: 0, pushed: true }
  base['forge.updateBranch'] = { args: z.tuple([z.string(), z.string(), z.string()]), run: async () => done }
  const methods = registerThreadStartHandlers(base)
  expect(await methods['forge.updateBranch']!.run('t', 'r', 'https://github.com/o/r/pull/4')).toEqual(done)
  expect(calls).toEqual([])
})
