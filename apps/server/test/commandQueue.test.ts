import { heavyCommand } from '@ramu/shared/heavyCommands'
import { describe, expect, it, vi } from 'vitest'
import type { HookCallback, HookInput } from '@anthropic-ai/claude-agent-sdk'
import { PROCESSOR_WAIT_MS } from '../src/background/admission'
import { CommandQueue, IDLE_HOLD_GRACE_MS, launchWhenRoom, waitedNote } from '../src/background/commandQueue'
import { heavyCommandHooks } from '../src/agent/heavyCommandHooks'
import { crowdedRoom, testRoom } from './testRoom'

const owner = (taskId: string, toolUseId?: string) => ({
  taskId,
  sessionId: `session-${taskId}`,
  command: 'pnpm test',
  ...(toolUseId ? { toolUseId } : {}),
})

/** Whether a heavy command would run at once: a probe asks for room and gives it straight back. */
const hasRoom = async (queue: CommandQueue) => {
  const abort = new AbortController()
  const probe = queue.acquire(owner('probe'), abort.signal)
  abort.abort()
  const room = await probe.catch(() => null)
  if (room) queue.release(room.id)
  return !!room
}

const settled = async <T>(promise: Promise<T>) => {
  let done = false
  void promise.then(
    () => (done = true),
    () => (done = true),
  )
  await new Promise((resolve) => setTimeout(resolve, 0))
  return done
}

describe('CommandQueue', () => {
  it('announces those waiting when why they wait changes, not at each check that changed nothing', async () => {
    const changed = vi.fn()
    const room = crowdedRoom()
    const queue = new CommandQueue(room, changed)
    await queue.acquire(owner('a'))
    const second = queue.acquire(owner('b'))
    changed.mockClear()
    queue.pump()
    queue.pump()
    expect(changed).not.toHaveBeenCalled()
    room.now = { why: 'disk', disk: 'Drive' }
    queue.pump()
    expect(changed).toHaveBeenCalledTimes(1)
    expect(queue.holdOf('b')).toMatchObject({ why: 'disk', disk: 'Drive' })
    room.now = null
    queue.pump()
    expect((await second).how).toBe('room')
  })

  it('lets a caller hold a place in the app line for a command that is not an app launch', async () => {
    const queue = new CommandQueue(crowdedRoom())
    const apps = await queue.acquire(owner('lander'), undefined, 'app')
    // An Electron or perf run waits until it gives its app place back; one heavy command still runs beside it.
    const perf = queue.acquire({ ...owner('agent'), command: 'pnpm perf:check' })
    expect(await settled(perf)).toBe(false)
    const build = await queue.acquire(owner('other'))
    expect(build.how).toBe('free')
    queue.release(apps.id)
    expect(await settled(perf)).toBe(false)
    queue.release(build.id)
    expect((await perf).how).toBe('room')
  })

  it('runs any number at once while the host has room', async () => {
    const queue = new CommandQueue(testRoom())
    for (const taskId of ['a', 'b', 'c', 'd', 'e', 'f']) expect((await queue.acquire(owner(taskId))).how).toBe('free')
    expect(queue.runningCount()).toBe(6)
  })

  it('keeps one running while the host is short of something, and lets the rest through first come, first served', async () => {
    const queue = new CommandQueue(crowdedRoom())
    const first = await queue.acquire(owner('a'))
    expect(first.how).toBe('free')
    const second = queue.acquire(owner('b'))
    const third = queue.acquire(owner('c'))
    expect(await settled(second)).toBe(false)
    expect(queue.holdOf('b')?.commands[0]?.ahead).toBe(0)
    expect(queue.holdOf('c')?.commands[0]?.ahead).toBe(1)
    expect(queue.holdOf('c')).toMatchObject({ kind: 'command', why: 'memory' })

    queue.release(first.id)
    const room = await second
    expect(room.how).toBe('room')
    expect(await settled(third)).toBe(false)
    expect(queue.holdOf('c')?.commands[0]?.ahead).toBe(0)
    queue.release(room.id)
    expect((await third).aheadAtStart).toBe(1)
  })

  it('goes ahead after a while when only the processor holds it, and never while memory does', async () => {
    let clock = 0
    const room = testRoom({ why: 'processor' })
    const queue = new CommandQueue(
      room,
      () => {},
      () => clock,
    )
    await queue.acquire(owner('a'))
    const second = queue.acquire(owner('b'))
    clock = PROCESSOR_WAIT_MS.unattended - 1
    queue.pump()
    expect(await settled(second)).toBe(false)
    clock += 1
    queue.pump()
    expect((await second).how).toBe('room')
    room.now = { why: 'memory' }
    const third = queue.acquire(owner('c'))
    clock += 10 * PROCESSOR_WAIT_MS.unattended
    queue.pump()
    expect(await settled(third)).toBe(false)
  })

  it('lets a stopped thread leave the line without giving it room', async () => {
    const queue = new CommandQueue(crowdedRoom())
    const first = await queue.acquire(owner('a'))
    const abort = new AbortController()
    const stopped = queue.acquire(owner('b'), abort.signal)
    const next = queue.acquire(owner('c'))
    abort.abort()
    await expect(stopped).rejects.toThrow('Stopped waiting for room.')
    expect(queue.holdOf('b')).toBeNull()
    expect(queue.holdOf('c')?.commands[0]?.ahead).toBe(0)

    queue.leave('session-c')
    await expect(next).rejects.toThrow('Stopped waiting for room.')
    expect(queue.holdOf('c')).toBeNull()
    queue.release(first.id)
    expect(await hasRoom(queue)).toBe(true)
  })

  it('gives back the room of a session that stopped', async () => {
    const queue = new CommandQueue(crowdedRoom())
    await queue.acquire(owner('a'))
    const waiting = queue.acquire(owner('b'))
    queue.leave('session-a')
    expect((await waiting).how).toBe('room')
  })

  it('runs a thread’s waiting commands at once on Start now', async () => {
    const queue = new CommandQueue(crowdedRoom())
    await queue.acquire(owner('a'))
    const waiting = queue.acquire(owner('b'))
    expect(queue.startNow('a')).toBe(false)
    expect(queue.startNow('b')).toBe(true)
    const room = await waiting
    expect(room.how).toBe('start-now')
    expect(waitedNote(room)).toMatch(/Start now/)
  })

  it('holds the room of a command moved to the background until that command ends', async () => {
    const queue = new CommandQueue(crowdedRoom())
    const room = await queue.acquire(owner('a', 'call-1'))
    queue.runsAsTask(room.id, 'bg-1')
    const waiting = queue.acquire(owner('b'))
    queue.turnEnded('session-a', ({ agentId }) => agentId === 'bg-1')
    expect(await settled(waiting)).toBe(false)
    queue.taskEnded('session-a', 'bg-1')
    expect((await waiting).how).toBe('room')
  })

  it('gives back a call’s room when its turn ends without the call reporting its end', async () => {
    const queue = new CommandQueue(crowdedRoom())
    await queue.acquire(owner('a', 'call-1'))
    const waiting = queue.acquire(owner('b'))
    queue.turnEnded('session-a', () => false)
    expect((await waiting).how).toBe('room')
  })

  it('holds a launched background command’s room until it exits, and none for one already running', async () => {
    const queue = new CommandQueue(crowdedRoom())
    const fresh = await launchWhenRoom(queue, owner('a'), 'build', undefined, () => ({
      id: 't1',
      startedAt: Date.now(),
      state: 'running',
    }))
    expect(fresh.note).toBeNull()
    expect(await hasRoom(queue)).toBe(false)
    const again = launchWhenRoom(queue, owner('b'), 'build', undefined, () => ({
      id: 't0',
      startedAt: 0,
      state: 'running',
    }))
    expect(await settled(again)).toBe(false)
    queue.terminalExited('t1')
    const { note } = await again
    expect(note).toMatch(/held this heavy command/)
    expect(await hasRoom(queue)).toBe(true)
  })
})

describe('heavyCommandHooks', () => {
  const pre = (queue: CommandQueue, taskId: string) =>
    heavyCommandHooks(queue, { taskId, sessionId: `session-${taskId}` }, (command) =>
      heavyCommand(command, { project: ['./e2e.sh'] }),
    ).PreToolUse![0]!.hooks[0] as HookCallback
  const post = (queue: CommandQueue, taskId: string) =>
    heavyCommandHooks(queue, { taskId, sessionId: `session-${taskId}` }, () => null).PostToolUse![0]!
      .hooks[0] as HookCallback
  const call = (command: string, id: string, extra: Record<string, unknown> = {}) =>
    ({
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_input: { command, ...extra },
      tool_use_id: id,
      session_id: 'p',
      transcript_path: '',
      cwd: '/work',
    }) as unknown as HookInput
  const signal = () => ({ signal: new AbortController().signal })

  it('never holds a light command, even when the host is full', async () => {
    const queue = new CommandQueue(crowdedRoom())
    await queue.acquire(owner('x'))
    await expect(pre(queue, 'a')(call('git status', '1'), '1', signal())).resolves.toEqual({})
    await expect(pre(queue, 'a')(call('pnpm vitest run src/a.test.ts', '2'), '2', signal())).resolves.toEqual({})
    expect(queue.holdOf('a')).toBeNull()
  })

  it('holds a heavy call until there is room, names it on the thread and tells the agent it waited', async () => {
    const queue = new CommandQueue(crowdedRoom())
    const first = await queue.acquire(owner('x'))
    const held = pre(queue, 'a')(call('./e2e.sh', 'call-9'), 'call-9', signal())
    expect(await settled(held)).toBe(false)
    expect(queue.holdOf('a')?.commands).toEqual([
      expect.objectContaining({ command: './e2e.sh', toolUseId: 'call-9', ahead: 0 }),
    ])
    queue.release(first.id)
    const output = (await held) as { hookSpecificOutput?: { additionalContext?: string } }
    expect(output.hookSpecificOutput?.additionalContext).toMatch(/held this heavy command/)

    const done = {
      ...(call('./e2e.sh', 'call-9') as object),
      hook_event_name: 'PostToolUse',
      tool_response: {},
    } as unknown as HookInput
    await post(queue, 'a')(done, 'call-9', signal())
    expect(await hasRoom(queue)).toBe(true)
  })

  it('refuses a heavy call stopped while it waited', async () => {
    const queue = new CommandQueue(crowdedRoom())
    await queue.acquire(owner('x'))
    const abort = new AbortController()
    const held = pre(queue, 'a')(call('pnpm install', '1'), '1', { signal: abort.signal })
    abort.abort()
    await expect(held).resolves.toMatchObject({ hookSpecificOutput: { permissionDecision: 'deny' } })
    expect(queue.holdOf('a')).toBeNull()
  })

  it('keeps the room of a call that runs in the background', async () => {
    const queue = new CommandQueue(crowdedRoom())
    await pre(queue, 'a')(call('pnpm build', '1', { run_in_background: true }), '1', signal())
    const done = {
      ...(call('pnpm build', '1', { run_in_background: true }) as object),
      hook_event_name: 'PostToolUse',
      tool_response: { backgroundTaskId: 'bg-7' },
    } as unknown as HookInput
    await post(queue, 'a')(done, '1', signal())
    expect(await hasRoom(queue)).toBe(false)
    queue.taskEnded('session-a', 'bg-7')
    expect(await hasRoom(queue)).toBe(true)
  })
})

describe('app and browser launches', () => {
  const owner = (taskId: string, command: string) => ({ taskId, sessionId: `s-${taskId}`, command })

  it('wait in a line of their own while the host is short, and run side by side while it has room', async () => {
    const room = testRoom()
    const queue = new CommandQueue(room)
    await queue.acquire(owner('a', 'pnpm test:desktop-smoke'))
    expect((await queue.acquire(owner('b', 'node /tmp/ramu-shots/launch.mjs'))).how).toBe('free')
    room.now = { why: 'memory' }
    const app = queue.acquire(owner('c', 'npx electron .'))
    // One heavy command always runs, whatever apps are open.
    expect((await queue.acquire(owner('d', 'pnpm build'))).how).toBe('free')
    void queue.acquire(owner('e', 'pnpm install'))
    await Promise.resolve()
    expect(queue.holdOf('c')).toMatchObject({ app: true, why: 'memory', commands: [{ ahead: 0 }] })
    expect(queue.holdOf('e')).toMatchObject({ why: 'memory', commands: [{ ahead: 0 }] })
    expect(queue.holdOf('e')).not.toHaveProperty('app')
    room.now = null
    queue.pump()
    expect((await app).how).toBe('room')
    expect(queue.runningCount()).toBe(5)
  })

  it('give their place back when the thread’s turn ends or its session stops', async () => {
    const queue = new CommandQueue(crowdedRoom())
    await queue.acquire(owner('a', 'npx playwright test'))
    const waiting = queue.acquire(owner('b', 'npx electron .'))
    let started = false
    void waiting.then(() => (started = true))
    queue.turnEnded('s-a', () => false)
    await Promise.resolve()
    expect(started).toBe(true)
    queue.leave('s-b')
    expect(queue.runningCount()).toBe(0)
  })
})

describe('idle reclamation and simultaneous releases', () => {
  it('releases heavy commands and Electron/app terminals of idle, stopped or usage-limit threads after grace', async () => {
    let clock = 1000
    const idleMap = new Map<string, number>()
    const onIdleRelease = vi.fn()
    const onSlotFreed = vi.fn()
    const queue = new CommandQueue(
      crowdedRoom(),
      () => {},
      () => clock,
      {
        idlePolicy: {
          idleSince: (taskId) => idleMap.get(taskId) ?? null,
          graceMs: IDLE_HOLD_GRACE_MS,
          onIdleRelease,
        },
        onSlotFreed,
      },
    )
    // Thread hits usage limit while holding an Electron background terminal in the app lane.
    const electron = await queue.acquire({ taskId: 'limited', sessionId: 's-lim', command: 'npx electron .' })
    queue.runsAsTerminal(electron.id, 'term-electron')
    idleMap.set('limited', clock)

    const nextApp = queue.acquire({ taskId: 'active', sessionId: 's-act', command: 'pnpm test:desktop-smoke' })
    expect(await settled(nextApp)).toBe(false)

    // Before the grace period elapses, the slot stays held.
    clock += IDLE_HOLD_GRACE_MS - 1
    expect(queue.reclaimIdle()).toBe(0)
    expect(await settled(nextApp)).toBe(false)

    // Once the grace period passes, the idle thread's Electron slot is reclaimed and the waiter wakes immediately.
    clock += 1
    expect(queue.reclaimIdle()).toBe(1)
    expect((await nextApp).how).toBe('room')
    expect(onIdleRelease).toHaveBeenCalledWith({
      taskId: 'limited',
      command: 'npx electron .',
      app: true,
      terminalId: 'term-electron',
    })
    expect(onSlotFreed).toHaveBeenCalledTimes(1)
  })

  it('wakes waiters in order on releases that follow each other, whatever changed() reads meanwhile', async () => {
    const running: number[] = []
    const queue: CommandQueue = new CommandQueue(crowdedRoom(), () => running.push(queue.runningCount()))
    const first = await queue.acquire(owner('first'))
    const order: string[] = []
    const waiting = ['w1', 'w2', 'w3'].map((taskId) =>
      queue.acquire(owner(taskId)).then((room) => {
        order.push(taskId)
        return room
      }),
    )
    queue.release(first.id)
    queue.release((await waiting[0]!).id)
    await waiting[1]
    expect(order).toEqual(['w1', 'w2'])
    expect(queue.holdOf('w3')?.commands[0]?.ahead).toBe(0)
    // Nobody ever saw the place empty between one ending and the next starting.
    expect(running.slice(-2)).toEqual([1, 1])
  })
})

describe('a chat’s heavy commands', () => {
  const owner = (taskId: string, command = 'pnpm test') => ({ taskId, sessionId: `session-${taskId}`, command })
  const chats = new Set(['chat', 'chat-2', 'chat-3'])
  const make = (room: ReturnType<typeof testRoom>) =>
    new CommandQueue(room, () => {}, Date.now, { isChat: (taskId) => chats.has(taskId) })

  it('does not wait for a busy processor, nor behind a thread’s', async () => {
    const queue = make(testRoom({ why: 'processor' }))
    await queue.acquire(owner('thread'))
    void queue.acquire(owner('thread-2'))
    await expect(queue.acquire(owner('chat'))).resolves.toMatchObject({ how: 'free' })
    expect(queue.holdOf('thread-2')?.commands[0]?.ahead).toBe(0)
  })

  it('goes next, ahead of threads, when memory is short', async () => {
    const queue = make(crowdedRoom())
    const first = await queue.acquire(owner('thread'))
    void queue.acquire(owner('thread-2'))
    const chat = queue.acquire(owner('chat'))
    expect(queue.runningCount()).toBe(1)
    queue.release(first.id)
    await expect(chat).resolves.toMatchObject({ how: 'room' })
    expect(queue.holdOf('thread-2')?.commands[0]?.ahead).toBe(0)
  })

  it('goes first for an app launch too', async () => {
    const queue = make(crowdedRoom())
    const open = await queue.acquire(owner('thread', 'electron .'))
    void queue.acquire(owner('thread-2', 'electron .'))
    const chat = queue.acquire(owner('chat', 'electron .'))
    queue.release(open.id)
    await expect(chat).resolves.toMatchObject({ how: 'room' })
    expect(queue.holdOf('thread-2')).not.toBeNull()
  })
})
