import { describe, expect, it, vi } from 'vitest'
import type {
  ComputerAction,
  ComputerBackend,
  ComputerCapture,
  ComputerGrant,
  ComputerTarget,
} from '@ramu/shared/computerBridge'
import { ComputerService, TEST_DEVICE_GENERATIONS } from '../src/computer/service'
import { ComputerRefusal, DEVICE_SEEN_MS, HUMAN_IDLE_MS } from '../src/computer/session'
import { AGENT_QUIET_MS, RECONNECT_MS } from '@ramu/shared/control/lease'
import { computerInputRefusal } from '@ramu/shared/computerControl'

const target: ComputerTarget = { id: 'calc', kind: 'app', name: 'Calculator' }
const grant = (patch: Partial<ComputerGrant> = {}): ComputerGrant => ({ target, observe: true, input: true, ...patch })

class FakeBackend implements ComputerBackend {
  performed: ComputerAction[] = []
  released = 0
  failNext = false
  hold: Promise<void> | null = null
  status() {
    return { available: true as const, computer: { id: 'a', name: 'Laptop' } }
  }
  async capture(): Promise<ComputerCapture> {
    return { mimeType: 'image/jpeg', data: 'AA==', width: 400, height: 300, scale: 2 }
  }
  async perform(_target: ComputerTarget, action: ComputerAction): Promise<ComputerCapture | void> {
    await this.hold
    if (this.failNext) {
      this.failNext = false
      throw new Error('driver lost')
    }
    this.performed.push(action)
  }
  releaseInput() {
    this.released++
  }
}

const setup = (patch?: Partial<ComputerGrant>) => {
  const backend = new FakeBackend()
  let clock = 1000
  const service = new ComputerService(backend, () => clock)
  const session = service.grant('thread', grant(patch))
  return { backend, service, session, tick: (ms: number) => (clock += ms) }
}

describe('computer session', () => {
  it('needs an open session, an observation and the latest observation id for each action', async () => {
    const { session, backend } = setup()
    await expect(session.observe('run')).rejects.toBeInstanceOf(ComputerRefusal)
    session.open('run')
    await expect(session.act('run', 'nope', { kind: 'key', key: 'Enter' })).rejects.toThrow(/out of date/)
    const first = await session.observe('run')
    await session.act('run', first.id, { kind: 'click', x: 10, y: 10 })
    expect(backend.performed).toEqual([{ kind: 'click', x: 10, y: 10 }])
    // The action consumed the observation.
    await expect(session.act('run', first.id, { kind: 'key', key: 'Enter' })).rejects.toThrow(/out of date/)
  })

  it('rejects out-of-range points and oversize text before touching the computer', async () => {
    const { session, backend } = setup()
    session.open('run')
    const frame = await session.observe('run')
    await expect(session.act('run', frame.id, { kind: 'click', x: 400, y: 10 })).rejects.toThrow(/outside/)
    const again = await session.observe('run')
    await expect(session.act('run', again.id, { kind: 'type', text: 'x'.repeat(2001) })).rejects.toThrow(/characters/)
    expect(backend.performed).toEqual([])
  })

  it('keeps observation and input grants separate', async () => {
    const view = setup({ input: false })
    view.session.open('run')
    const frame = await view.session.observe('run')
    await expect(view.session.act('run', frame.id, { kind: 'key', key: 'a' })).rejects.toThrow(/Input is not granted/)
    const blind = setup({ observe: false })
    blind.session.open('run')
    await expect(blind.session.observe('run')).rejects.toThrow(/not granted/)
    await expect(blind.session.view()).rejects.toThrow(/not granted/)
  })

  it('refuses agent work while a person controls, and requires a fresh observation after they give it back', async () => {
    const { session, backend } = setup()
    session.open('run')
    const frame = await session.observe('run')
    session.takeControl('phone')
    expect(backend.released).toBeGreaterThan(0)
    await expect(session.act('run', frame.id, { kind: 'key', key: 'a' })).rejects.toThrow(/out of date|controlling/)
    expect(() => session.open('run')).toThrow(/is using this (app|computer) right now/)
    session.giveToAgent('phone', 'run')
    await expect(session.act('run', frame.id, { kind: 'key', key: 'a' })).rejects.toThrow(/out of date/)
    const fresh = await session.observe('run')
    await session.act('run', fresh.id, { kind: 'key', key: 'a' })
    expect(backend.performed).toEqual([{ kind: 'key', key: 'a' }])
  })

  it('drops queued agent actions when a person takes over, and waits for in-flight work', async () => {
    const { session, backend } = setup()
    session.open('run')
    const frame = await session.observe('run')
    let release!: () => void
    backend.hold = new Promise<void>((resolve) => (release = resolve))
    const inFlight = session.act('run', frame.id, { kind: 'key', key: 'a' })
    const queued = session.act('run', frame.id, { kind: 'key', key: 'b' })
    const queuedResult = expect(queued).rejects.toBeInstanceOf(ComputerRefusal)
    await new Promise((resolve) => setTimeout(resolve, 0))
    session.takeControl('phone')
    // The agent's last action has not settled, so human input is held back.
    await expect(session.humanInput('phone', session.state.generation, { kind: 'key', key: 'x' })).rejects.toThrow(
      /finishing/,
    )
    release()
    await inFlight
    await queuedResult
    await session.humanInput('phone', session.state.generation, { kind: 'key', key: 'x' })
    expect(backend.performed.map((action) => ('key' in action ? action.key : ''))).toEqual(['a', 'x'])
  })

  it('shows a watcher the picture an action came back with, without waiting for the next capture', async () => {
    const { session, backend } = setup()
    const after: ComputerCapture = { mimeType: 'image/png', data: 'QUZURVI=', width: 400, height: 300, scale: 1 }
    backend.perform = async (_target, action) => {
      backend.performed.push(action)
      return after
    }
    const first = await session.view()
    session.takeControl('phone')
    await session.humanInput('phone', session.state.generation, { kind: 'click', x: 1, y: 1 })
    const next = await session.view(first.hash)
    expect(next.capture.data).toBe('QUZURVI=')
  })

  it('accepts human input only from the controller, on a current generation and a fresh frame', async () => {
    const { session, tick } = setup()
    session.takeControl('phone')
    const generation = session.state.generation
    const action: ComputerAction = { kind: 'click', x: 5, y: 5 }
    await expect(session.humanInput('tablet', generation, action)).rejects.toThrow(/does not control/)
    await expect(session.humanInput('phone', generation - 1, action)).rejects.toThrow(/Control changed/)
    // An old picture is no reason to refuse a person's input.
    tick(60_000)
    await session.humanInput('phone', generation, action)
  })

  it('refuses a person’s input that never ran in words every viewer recognises', async () => {
    const { session, backend } = setup()
    session.open('run')
    const frame = await session.observe('run')
    let release!: () => void
    backend.hold = new Promise<void>((resolve) => (release = resolve))
    const inFlight = session.act('run', frame.id, { kind: 'key', key: 'a' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    session.takeControl('phone')
    const generation = session.state.generation
    const action: ComputerAction = { kind: 'key', key: 'x' }
    const refusal = (work: Promise<unknown>) =>
      work.then(
        () => 'ran',
        (error: Error) => computerInputRefusal(error.message),
      )
    expect(await refusal(session.humanInput('phone', generation, action))).toBe('busy')
    release()
    await inFlight
    expect(await refusal(session.humanInput('phone', generation - 1, action))).toBe('stale')
    expect(await refusal(session.humanInput('tablet', generation, action))).toBe('control')
    expect(backend.performed.map((done) => ('key' in done ? done.key : ''))).toEqual(['a'])
  })

  it('lets another of the person’s devices take over, and back', () => {
    const { session } = setup()
    session.takeControl('phone')
    session.takeControl('desktop-b')
    expect(session.state.controller).toEqual({ kind: 'human', deviceId: 'desktop-b' })
    session.takeControl('phone')
    expect(session.state.controller).toEqual({ kind: 'human', deviceId: 'phone' })
  })

  it('keeps the screen for a device that lost its connection, and frees it when it stays away', () => {
    vi.useFakeTimers()
    try {
      const { session, backend } = setup()
      session.takeControl('phone')
      const before = backend.released
      session.controllerDisconnected('phone')
      expect(session.state).toMatchObject({ paused: true, controller: { kind: 'human', deviceId: 'phone' } })
      expect(backend.released).toBeGreaterThan(before)
      expect(() => session.open('run')).toThrow(/lost its connection/)
      // Back in time: it carries on, with nothing to take over.
      vi.advanceTimersByTime(RECONNECT_MS - 1)
      session.seen('phone')
      expect(session.state).toMatchObject({ paused: false, controller: { kind: 'human', deviceId: 'phone' } })
      session.controllerDisconnected('phone')
      vi.advanceTimersByTime(RECONNECT_MS)
      // Free for anyone, never handed straight to the agent.
      expect(session.state).toMatchObject({ paused: false, controller: { kind: 'none' } })
      session.open('run')
      expect(session.state).toMatchObject({ controller: { kind: 'agent', runId: 'run' }, observed: false })
    } finally {
      vi.useRealTimers()
    }
  })

  it('notices a device that stopped asking for the screen, but never counts the person at the computer as away', () => {
    vi.useFakeTimers()
    try {
      const { session } = setup()
      session.takeControl('phone')
      vi.advanceTimersByTime(DEVICE_SEEN_MS - 1)
      session.seen('phone')
      vi.advanceTimersByTime(DEVICE_SEEN_MS - 1)
      expect(session.state.paused).toBe(false)
      vi.advanceTimersByTime(1)
      expect(session.state.paused).toBe(true)
      vi.advanceTimersByTime(RECONNECT_MS)
      expect(session.state.controller).toEqual({ kind: 'none' })
      session.takeControl('local')
      vi.advanceTimersByTime(60 * 60_000)
      expect(session.state).toMatchObject({ paused: false, controller: { kind: 'human', deviceId: 'local' } })
    } finally {
      vi.useRealTimers()
    }
  })

  it('is free for the person once the agent leaves it alone in a long turn, or waits for them', async () => {
    vi.useFakeTimers()
    try {
      const { session, backend } = setup()
      session.open('run')
      await session.observe('run')
      vi.advanceTimersByTime(AGENT_QUIET_MS - 1)
      expect(session.state.quiet).toBe(false)
      vi.advanceTimersByTime(1)
      expect(session.state.quiet).toBe(true)
      // The person just uses it. The agent then has to wait, and to look again before it acts.
      await session.humanInput('phone', session.state.generation, { kind: 'key', key: 'x' })
      expect(session.state.controller).toEqual({ kind: 'human', deviceId: 'phone' })
      expect(() => session.open('run')).toThrow(/is using this/)
      session.stop('run')
      session.takeControl('phone')
      session.giveToAgent('phone', 'next')
      const frame = await session.observe('next')
      session.rest('next')
      expect(session.state.quiet).toBe(true)
      // Nobody used it meanwhile: the agent carries on from what it saw.
      await session.act('next', frame.id, { kind: 'key', key: 'a' })
      expect(session.state).toMatchObject({ quiet: false, controller: { kind: 'agent', runId: 'next' } })
      expect(backend.performed.map((action) => ('key' in action ? action.key : ''))).toEqual(['x', 'a'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('control follows use: first input takes a free screen, and the agent takes it back once the person stops', async () => {
    const { session, tick } = setup()
    await session.humanInput('phone', 0, { kind: 'key', key: 'a' })
    expect(session.state.controller).toEqual({ kind: 'human', deviceId: 'phone' })
    tick(5_000)
    expect(() => session.open('run')).toThrow(/comes back to you by itself/)
    tick(HUMAN_IDLE_MS)
    session.open('run')
    expect(session.state.controller).toEqual({ kind: 'agent', runId: 'run' })
  })

  it('a screen the person handed back a moment ago is not taken again by input that arrives late', async () => {
    const { session } = setup()
    session.takeControl('phone')
    session.giveToAgent('phone', 'run')
    session.stop('run')
    expect(session.state.controller).toEqual({ kind: 'none' })
    await expect(session.humanInput('phone', session.state.generation, { kind: 'key', key: 'a' })).rejects.toThrow(
      /does not control/,
    )
    expect(session.state.controller).toEqual({ kind: 'none' })
    session.open('next')
    expect(session.state.controller).toEqual({ kind: 'agent', runId: 'next' })
    session.stop('next')
    session.takeControl('phone')
    await session.humanInput('phone', session.state.generation, { kind: 'key', key: 'a' })
    expect(session.state.controller).toEqual({ kind: 'human', deviceId: 'phone' })
  })

  it('moving the pointer over a free screen takes nothing', async () => {
    const { session, backend } = setup()
    await expect(session.humanInput('desktop', 0, { kind: 'move', x: 1, y: 1 })).rejects.toThrow(/does not control/)
    expect(session.state.controller).toEqual({ kind: 'none' })
    expect(backend.performed).toEqual([])
  })

  it('a viewer closing without ever holding the screen leaves it free to use', async () => {
    const { session } = setup()
    session.giveToAgent('phone', 'run')
    session.stop('run')
    await session.humanInput('phone', session.state.generation, { kind: 'key', key: 'a' })
    expect(session.state.controller).toEqual({ kind: 'human', deviceId: 'phone' })
  })

  it('reports an action that failed as possibly applied and never retries it', async () => {
    const { session, backend } = setup()
    session.open('run')
    const frame = await session.observe('run')
    backend.failNext = true
    await expect(session.act('run', frame.id, { kind: 'key', key: 'a' })).rejects.toThrow(/may or may not have run/)
    expect(backend.performed).toEqual([])
    await expect(session.act('run', frame.id, { kind: 'key', key: 'a' })).rejects.toThrow(/out of date/)
  })

  it('stops a run without disturbing a person who took over, and revoking closes the session', async () => {
    const { session, service } = setup()
    session.open('run')
    session.takeControl('phone')
    service.endRun('thread', 'run')
    expect(session.state.controller).toEqual({ kind: 'human', deviceId: 'phone' })
    service.revoke('thread')
    expect(service.session('thread')).toBeUndefined()
    await expect(session.view()).rejects.toThrow(/closed/)
  })

  it('shows a watcher the next picture when control changes during a capture, and still refuses the agent', async () => {
    const { session, backend } = setup()
    let captures = 0
    backend.capture = async () => {
      captures++
      if (captures === 1) session.open('run')
      return { mimeType: 'image/jpeg', data: 'AA==', width: 400, height: 300, scale: 2 }
    }
    const frame = await session.view()
    expect(captures).toBeGreaterThanOrEqual(2)
    expect(frame.generation).toBe(session.state.generation)
    session.revoke()

    const agent = setup()
    agent.session.open('run')
    agent.backend.capture = async () => {
      agent.session.takeControl('phone')
      return { mimeType: 'image/jpeg', data: 'AA==', width: 400, height: 300, scale: 2 }
    }
    await expect(agent.session.observe('run')).rejects.toThrow(/changed during capture/)
  })

  it('reuses post-action captures with a fresh observationId while rejecting replay of the old id', async () => {
    const { session, backend } = setup()
    session.open('run')
    const first = await session.observe('run')
    backend.perform = async (_target, action) => {
      backend.performed.push(action)
      return { mimeType: 'image/png', data: 'QUZURVI=', width: 400, height: 300, scale: 2, text: 'after-tree' }
    }
    const next = await session.act('run', first.id, { kind: 'click', x: 10, y: 10 })
    expect(next).not.toBeNull()
    expect(next!.id).not.toBe(first.id)
    expect(next!.capture.text).toBe('after-tree')
    expect(session.currentObservationId()).toBe(next!.id)
    await expect(session.act('run', first.id, { kind: 'key', key: 'Enter' })).rejects.toThrow(/out of date/)
    await expect(session.act('run', next!.id, { kind: 'key', key: 'Enter' })).resolves.toMatchObject({
      id: expect.any(String),
    })
  })

  it('preserves latest observationId when backend throws ComputerNotRun, while clearing on uncertain errors', async () => {
    const { ComputerNotRun } = await import('@ramu/shared/computerBridge')
    const { session, backend } = setup()
    session.open('run')
    const first = await session.observe('run')
    backend.perform = async () => {
      throw new ComputerNotRun('The computer is locked.')
    }
    await expect(session.act('run', first.id, { kind: 'key', key: 'a' })).rejects.toThrow('The computer is locked.')
    expect(session.currentObservationId()).toBe(first.id)
    backend.perform = async (_target, action) => {
      backend.performed.push(action)
    }
    await session.act('run', first.id, { kind: 'key', key: 'b' })
    expect(backend.performed).toEqual([{ kind: 'key', key: 'b' }])
    expect(session.currentObservationId()).toBeNull()
  })

  it('defaults scroll coordinates to observed screen center and rejects zero-delta scroll', async () => {
    const { session, backend } = setup()
    session.open('run')
    const first = await session.observe('run')
    await expect(session.act('run', first.id, { kind: 'scroll', dx: 0, dy: 0 })).rejects.toThrow(/non-zero/)
    expect(session.currentObservationId()).toBe(first.id)
    await session.act('run', first.id, { kind: 'scroll', dx: 0, dy: 200 })
    expect(backend.performed).toEqual([{ kind: 'scroll', x: 200, y: 150, dx: 0, dy: 200 }])
  })

  it('ends a test device’s session when the device goes, without reading as a refusal', async () => {
    const { service, session } = setup()
    service.rememberAccessRun('thread', 'run')
    service.end('thread')
    expect(service.session('thread')).toBeUndefined()
    expect(service.accessRequest('run')).toBeUndefined()
    await expect(session.view()).rejects.toThrow(/closed/)
  })

  it('never takes input meant for another of the thread’s screens, or for one it replaced', async () => {
    const { service, backend, session } = setup()
    const devices = new ComputerService(backend, Date.now, TEST_DEVICE_GENERATIONS)
    const device = devices.grant('thread', grant(), { id: 'test-device:thread', name: 'iPhone 17', backend })
    session.takeControl('phone')
    device.takeControl('phone')
    const late = session.state.generation
    expect(device.state.generation).not.toBe(late)
    const tap = { kind: 'click' as const, x: 1, y: 1 }
    await expect(device.humanInput('phone', late, tap)).rejects.toThrow(/Control changed/)
    const replacement = service.grant('thread', grant())
    replacement.takeControl('phone')
    await expect(replacement.humanInput('phone', late, tap)).rejects.toThrow(/Control changed/)
  })

  it('replaces an earlier grant for the thread and revokes the old session', async () => {
    const { service, session } = setup()
    const replacement = service.grant('thread', grant({ target: { id: 'notes', kind: 'app', name: 'Notes' } }))
    expect(replacement.target.id).toBe('notes')
    await expect(session.view()).rejects.toThrow(/closed/)
  })
})
