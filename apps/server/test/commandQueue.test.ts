import { describe, expect, it, vi } from 'vitest'
import type { HookCallback, HookInput } from '@anthropic-ai/claude-agent-sdk'
import { roomInUse } from '@ramu/shared/resources'
import { AdmissionQueue } from '../src/background/admission'
import { CommandQueue, IDLE_HOLD_GRACE_MS, launchWhenRoom, waitedNote } from '../src/background/commandQueue'
import { heavyCommandHooks } from '../src/agent/heavyCommandHooks'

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
  it('lets a caller hold a place in the app line for a command that is not an app launch', async () => {
    const queue = new CommandQueue(() => 2)
    const suite = await queue.acquire(owner('lander'))
    const apps = await queue.acquire(owner('lander'), undefined, 'app')
    expect(apps.how).toBe('free')
    // An Electron or perf run waits until the suite gives its app place back; other heavy work still has room.
    const perf = queue.acquire({ ...owner('agent'), command: 'pnpm perf:check' })
    expect(await settled(perf)).toBe(false)
    expect((await queue.acquire(owner('other'))).how).toBe('free')
    queue.release(apps.id)
    expect((await perf).how).toBe('room')
    queue.release(suite.id)
  })

  it('runs up to the limit at once and lets the rest through first come, first served', async () => {
    const queue = new CommandQueue(() => 1)
    const first = await queue.acquire(owner('a'))
    expect(first.how).toBe('free')
    const second = queue.acquire(owner('b'))
    const third = queue.acquire(owner('c'))
    expect(await settled(second)).toBe(false)
    expect(queue.holdOf('b')?.commands[0]?.ahead).toBe(0)
    expect(queue.holdOf('c')?.commands[0]?.ahead).toBe(1)
    expect(queue.holdOf('c')).toMatchObject({ kind: 'command', running: 1, limit: 1 })

    queue.release(first.id)
    const room = await second
    expect(room.how).toBe('room')
    expect(await settled(third)).toBe(false)
    expect(queue.holdOf('c')?.commands[0]?.ahead).toBe(0)
    queue.release(room.id)
    expect((await third).aheadAtStart).toBe(1)
  })

  it('lets a stopped thread leave the line without giving it room', async () => {
    const queue = new CommandQueue(() => 1)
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
    const queue = new CommandQueue(() => 1)
    await queue.acquire(owner('a'))
    const waiting = queue.acquire(owner('b'))
    queue.leave('session-a')
    expect((await waiting).how).toBe('room')
  })

  it('runs a thread’s waiting commands at once on Start now', async () => {
    const queue = new CommandQueue(() => 1)
    await queue.acquire(owner('a'))
    const waiting = queue.acquire(owner('b'))
    expect(queue.startNow('a')).toBe(false)
    expect(queue.startNow('b')).toBe(true)
    const room = await waiting
    expect(room.how).toBe('start-now')
    expect(waitedNote(room)).toMatch(/Start now/)
  })

  it('holds the room of a command moved to the background until that command ends', async () => {
    const queue = new CommandQueue(() => 1)
    const room = await queue.acquire(owner('a', 'call-1'))
    queue.runsAsTask(room.id, 'bg-1')
    const waiting = queue.acquire(owner('b'))
    queue.turnEnded('session-a', ({ agentId }) => agentId === 'bg-1')
    expect(await settled(waiting)).toBe(false)
    queue.taskEnded('session-a', 'bg-1')
    expect((await waiting).how).toBe('room')
  })

  it('gives back a call’s room when its turn ends without the call reporting its end', async () => {
    const queue = new CommandQueue(() => 1)
    await queue.acquire(owner('a', 'call-1'))
    const waiting = queue.acquire(owner('b'))
    queue.turnEnded('session-a', () => false)
    expect((await waiting).how).toBe('room')
  })

  it('holds a launched background command’s room until it exits, and none for one already running', async () => {
    const queue = new CommandQueue(() => 1)
    const fresh = await launchWhenRoom(queue, owner('a'), true, undefined, () => ({
      id: 't1',
      startedAt: Date.now(),
      state: 'running',
    }))
    expect(fresh.note).toBeNull()
    expect(await hasRoom(queue)).toBe(false)
    const again = launchWhenRoom(queue, owner('b'), true, undefined, () => ({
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
    heavyCommandHooks(queue, { taskId, sessionId: `session-${taskId}` }, () => ['./e2e.sh']).PreToolUse![0]!
      .hooks[0] as HookCallback
  const post = (queue: CommandQueue, taskId: string) =>
    heavyCommandHooks(queue, { taskId, sessionId: `session-${taskId}` }, () => []).PostToolUse![0]!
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
    const queue = new CommandQueue(() => 1)
    await queue.acquire(owner('x'))
    await expect(pre(queue, 'a')(call('git status', '1'), '1', signal())).resolves.toEqual({})
    await expect(pre(queue, 'a')(call('pnpm vitest run src/a.test.ts', '2'), '2', signal())).resolves.toEqual({})
    expect(queue.holdOf('a')).toBeNull()
  })

  it('holds a heavy call until there is room, names it on the thread and tells the agent it waited', async () => {
    const queue = new CommandQueue(() => 1)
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
    const queue = new CommandQueue(() => 1)
    await queue.acquire(owner('x'))
    const abort = new AbortController()
    const held = pre(queue, 'a')(call('pnpm install', '1'), '1', { signal: abort.signal })
    abort.abort()
    await expect(held).resolves.toMatchObject({ hookSpecificOutput: { permissionDecision: 'deny' } })
    expect(queue.holdOf('a')).toBeNull()
  })

  it('keeps the room of a call that runs in the background', async () => {
    const queue = new CommandQueue(() => 1)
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

  it('wait in a line of their own, one at a time, beside the heavy commands', async () => {
    const queue = new CommandQueue(
      () => 2,
      () => {},
      Date.now,
      () => 1,
    )
    const order: string[] = []
    const run = (taskId: string, command: string) =>
      queue.acquire(owner(taskId, command)).then((room) => {
        order.push(taskId)
        return room
      })
    const smoke = await run('a', 'pnpm test:desktop-smoke')
    // A second app launch waits although heavy commands have room; builds still start beside the open app.
    void run('b', 'node /tmp/ramu-shots/launch.mjs')
    const build = await run('c', 'pnpm build')
    await run('d', 'pnpm test')
    void run('e', 'pnpm install')
    await Promise.resolve()
    expect(order).toEqual(['a', 'c', 'd'])
    expect(queue.apps()).toEqual({ running: 1, limit: 1, waiting: 1 })
    expect(queue.holdOf('b')).toMatchObject({ app: true, running: 1, limit: 1, commands: [{ ahead: 0 }] })
    expect(queue.holdOf('e')).toMatchObject({ running: 2, limit: 2, commands: [{ ahead: 0 }] })
    expect(queue.holdOf('e')).not.toHaveProperty('app')
    // A build ending lets the install in, not the app launch.
    queue.release(build.id)
    await Promise.resolve()
    expect(order).toEqual(['a', 'c', 'd', 'e'])
    // The app closing lets the next launch in.
    queue.release(smoke.id)
    await Promise.resolve()
    expect(order).toEqual(['a', 'c', 'd', 'e', 'b'])
    expect(queue.apps()).toEqual({ running: 1, limit: 1, waiting: 0 })
  })

  it('give their place back when the thread’s turn ends or its session stops', async () => {
    const queue = new CommandQueue(() => 2)
    await queue.acquire(owner('a', 'npx playwright test'))
    const waiting = queue.acquire(owner('b', 'npx electron .'))
    let started = false
    void waiting.then(() => (started = true))
    queue.turnEnded('s-a', () => false)
    await Promise.resolve()
    expect(started).toBe(true)
    queue.leave('s-b')
    expect(queue.apps().running).toBe(0)
  })
})

describe('delivery priority, idle reclamation, and simultaneous releases', () => {
  it('gives landing/delivery checks a reserved slot and priority over normal commands and app launches', async () => {
    const queue = new CommandQueue(
      () => 1,
      () => {},
      Date.now,
      () => 1,
    )
    const agentBuild = await queue.acquire({ taskId: 'agent-1', sessionId: 's-1', command: 'pnpm build' })
    const agentApp = await queue.acquire({ taskId: 'agent-2', sessionId: 's-2', command: 'npx electron .' })
    const normalQueued = queue.acquire({ taskId: 'agent-3', sessionId: 's-3', command: 'pnpm test' })
    expect(await settled(normalQueued)).toBe(false)

    // Delivery check runs immediately via its reserved slot even while normal heavy & app lanes are full.
    const delivery = await queue.acquire(
      { taskId: 'deliver-1', sessionId: 'lander:deliver-1', command: 'pnpm install --frozen-lockfile' },
      undefined,
      undefined,
      'delivery',
    )
    expect(delivery.how).toBe('free')
    expect(queue.hasDelivery()).toBe(true)

    // A second delivery serializes behind the first, and jumps ahead of normal waiters.
    const delivery2 = queue.acquire(
      { taskId: 'deliver-2', sessionId: 'lander:deliver-2', command: 'pnpm test' },
      undefined,
      undefined,
      'delivery',
    )
    expect(await settled(delivery2)).toBe(false)

    // While a delivery check runs, releasing the agent's app does not admit another normal app launch.
    const waitingApp = queue.acquire({ taskId: 'agent-4', sessionId: 's-4', command: 'pnpm test:desktop-smoke' })
    queue.release(agentApp.id)
    expect(await settled(waitingApp)).toBe(false)

    // Releasing the first delivery wakes the second delivery, not the normal waiter.
    queue.release(delivery.id)
    const delivery2Room = await delivery2
    expect(delivery2Room.how).toBe('room')
    expect(await settled(normalQueued)).toBe(false)
    expect(await settled(waitingApp)).toBe(false)

    // Once the second delivery finishes and the agent build finishes, both normal waiters wake up.
    queue.release(delivery2Room.id)
    expect((await waitingApp).how).toBe('room')
    queue.release(agentBuild.id)
    expect((await normalQueued).how).toBe('room')
    expect(queue.hasDelivery()).toBe(false)
  })

  it('releases heavy commands and Electron/app terminals of idle, stopped or usage-limit threads after grace', async () => {
    let clock = 1000
    const idleMap = new Map<string, number>()
    const onIdleRelease = vi.fn()
    const onSlotFreed = vi.fn()
    const queue = new CommandQueue(
      () => 1,
      () => {},
      () => clock,
      () => 1,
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

  it('wakes waiters in order on two simultaneous releases without skipping even with re-entrant changed() reads', async () => {
    const acquiredDuringChange: number[] = []
    let queue!: CommandQueue
    queue = new CommandQueue(
      () => 2,
      () => {
        acquiredDuringChange.push(queue.runningCount())
      },
    )
    const r1 = await queue.acquire(owner('r1'))
    const r2 = await queue.acquire(owner('r2'))
    const order: string[] = []
    const w1 = queue.acquire(owner('w1')).then((room) => {
      order.push('w1')
      return room
    })
    const w2 = queue.acquire(owner('w2')).then((room) => {
      order.push('w2')
      return room
    })
    const w3 = queue.acquire(owner('w3')).then((room) => {
      order.push('w3')
      return room
    })

    // Two simultaneous releases: w1 and w2 both wake in order, w3 stays 1st, and changed() never saw a transient dip below 2.
    queue.release(r1.id)
    queue.release(r2.id)
    await Promise.all([w1, w2])
    expect(order).toEqual(['w1', 'w2'])
    expect(await settled(w3)).toBe(false)
    expect(queue.holdOf('w3')?.commands[0]?.ahead).toBe(0)
    expect(acquiredDuringChange.slice(-2)).toEqual([2, 2])
  })

  it('simulated overload: delivery finishes without starving, idle Electron app reclaims, and queued threads drain cleanly', async () => {
    let clock = 0
    const working = new Set<string>(['agent-a', 'agent-b'])
    const idleSince = new Map<string, number>([['limit-reached-thread', 0]])
    const stoppedTerminals: string[] = []
    let admission!: AdmissionQueue
    const commandQueue = new CommandQueue(
      () => 1,
      () => {},
      () => clock,
      () => 1,
      {
        idlePolicy: {
          idleSince: (taskId) => idleSince.get(taskId) ?? null,
          graceMs: IDLE_HOLD_GRACE_MS,
          onIdleRelease: ({ app, terminalId }) => {
            if (app && terminalId) stoppedTerminals.push(terminalId)
          },
        },
        onSlotFreed: () => admission.pump(),
      },
    )
    admission = new AdmissionQueue(
      {
        pressure: () => null,
        running: () =>
          roomInUse({
            agents: working.size,
            devices: 0,
            heavyCommands: commandQueue.runningCount(),
            servers: 0,
          }),
        limit: () => 2,
        working: () => [...working],
        deliveryActive: () => commandQueue.hasDelivery(),
      },
      () => {},
      () => clock,
    )

    try {
      // Initial overloaded state: 2 working agents + 1 limit-reached thread holding an Electron app (used = 2.5 > limit 2).
      const electron = await commandQueue.acquire({
        taskId: 'limit-reached-thread',
        sessionId: 's-lim',
        command: 'npx electron .',
      })
      commandQueue.runsAsTerminal(electron.id, 'term-electron')
      const startedThreads: string[] = []
      const startThread = (taskId: string) => {
        const go = () => {
          if (admission.enter(taskId, go, undefined, 'delegated')) {
            startedThreads.push(taskId)
            working.add(taskId)
          }
        }
        go()
      }
      startThread('queued-1')
      startThread('queued-2')
      expect(startedThreads).toEqual([])
      expect(admission.queued()).toEqual(['queued-1', 'queued-2'])

      // Delivery check arrives for pnpm install: must NOT starve behind the idle Electron app or busy agents.
      const delivery = await commandQueue.acquire(
        {
          taskId: 'delivering-thread',
          sessionId: 'lander:delivering-thread',
          command: 'pnpm install --frozen-lockfile',
        },
        undefined,
        undefined,
        'delivery',
      )
      expect(delivery.how).toBe('free')

      // Even if one working agent finishes while delivery runs, delivery holds priority over new agent starts.
      working.delete('agent-a')
      admission.pump()
      expect(startedThreads).toEqual([])

      // Grace period passes: limit-reached thread's Electron app is reclaimed and stopped.
      clock += IDLE_HOLD_GRACE_MS
      expect(commandQueue.reclaimIdle()).toBe(1)
      expect(stoppedTerminals).toEqual(['term-electron'])

      // Delivery finishes: its slot frees, waking queued-1 immediately (1 working + 0 heavy -> room for 1).
      commandQueue.release(delivery.id)
      expect(startedThreads).toEqual(['queued-1'])

      // Remaining working agent finishes: queued-2 wakes up too; nothing stuck.
      working.delete('agent-b')
      admission.pump()
      expect(startedThreads).toEqual(['queued-1', 'queued-2'])
      expect(admission.queued()).toEqual([])
    } finally {
      admission.stop()
    }
  })
})
