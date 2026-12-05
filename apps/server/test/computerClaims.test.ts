import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ComputerAction, ComputerBackend, ComputerGrant } from '@ramu/shared/computerBridge'
import { CLAIM_IDLE_MS, ClaimWaitEnded, TargetClaims } from '../src/computer/claims'
import { ComputerService } from '../src/computer/service'
import { ComputerWaited } from '../src/computer/session'

const display: ComputerGrant = {
  target: { id: 'display:main', kind: 'display', name: 'Main' },
  observe: true,
  input: true,
}

function backend() {
  const performed: { action: ComputerAction; byPerson: boolean }[] = []
  const fake: ComputerBackend = {
    status: () => ({ available: true, computer: { id: 'local', name: 'Mac' } }),
    capture: async () => ({ mimeType: 'image/png', data: 'AAAA', width: 200, height: 100, scale: 2 }),
    perform: vi.fn(async (_target, action, options) => {
      performed.push({ action, byPerson: options?.byPerson === true })
    }),
    releaseInput: vi.fn(),
  }
  return { fake, performed }
}

/** Lets queued promise callbacks run, so a woken waiter has acted before the test looks. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

afterEach(() => {
  vi.useRealTimers()
})

describe('target claims', () => {
  it('serves waiters in the order they came, each once the one before lets go', async () => {
    const claims = new TargetClaims()
    const [a, b, c] = [{}, {}, {}]
    expect(claims.claim('display', a)).toBe(true)
    const order: string[] = []
    const second = claims.acquire('display', b).then(() => order.push('b'))
    const third = claims.acquire('display', c).then(() => order.push('c'))
    expect(claims.waiting().map((entry) => entry.position)).toEqual([2, 3])
    // A newcomer does not jump the line even though it only tries to claim.
    expect(claims.claim('display', {})).toBe(false)
    claims.release(a)
    await second
    expect(order).toEqual(['b'])
    expect(claims.waiting()).toEqual([{ owner: c, key: 'display', position: 2 }])
    claims.release(b)
    await third
    expect(order).toEqual(['b', 'c'])
  })

  it('hands the target on once its holder has left it idle', async () => {
    vi.useFakeTimers()
    let clock = 0
    const claims = new TargetClaims(() => clock)
    const [a, b] = [{}, {}]
    claims.claim('display', a)
    let got = false
    void claims.acquire('display', b).then(() => (got = true))
    clock += CLAIM_IDLE_MS - 1000
    await vi.advanceTimersByTimeAsync(CLAIM_IDLE_MS - 1000)
    expect(got).toBe(false)
    clock += 2000
    await vi.advanceTimersByTimeAsync(2000)
    expect(got).toBe(true)
    // The idle holder acting again now waits behind the one that took it.
    expect(claims.claim('display', a)).toBe(false)
  })

  it('lets a person take the target at once while the line keeps waiting', async () => {
    const claims = new TargetClaims()
    const [agent, person, waiting] = [{}, {}, {}]
    claims.claim('display', agent)
    let got = false
    void claims.acquire('display', waiting).then(() => (got = true))
    claims.take('display', person)
    await settle()
    expect(got).toBe(false)
    expect(claims.waiting()).toHaveLength(1)
    claims.release(person)
    await settle()
    expect(got).toBe(true)
  })

  it('ends a wait when its run is released, when its call is cancelled and when it runs out', async () => {
    vi.useFakeTimers()
    const claims = new TargetClaims()
    claims.claim('display', {})
    const released = {}
    const stopped = claims.acquire('display', released)
    claims.release(released)
    await expect(stopped).rejects.toMatchObject({ reason: 'released' })

    const abort = new AbortController()
    const cancelled = claims.acquire('display', {}, abort.signal)
    abort.abort()
    await expect(cancelled).rejects.toMatchObject({ reason: 'aborted' })

    const timed = claims.acquire('display', {}, undefined, 1000)
    const outcome = timed.catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(1001)
    expect(await outcome).toBeInstanceOf(ClaimWaitEnded)
    expect(await outcome).toMatchObject({ reason: 'timeout' })
    expect(claims.waiting()).toEqual([])
  })
})

describe('computer use takes turns', () => {
  it('lets a second thread wait its turn and go on by itself when the first finishes, with no extra call', async () => {
    const { fake, performed } = backend()
    const changes = vi.fn()
    const service = new ComputerService(fake)
    service.waitingChanged = changes
    const first = service.grant('t1', display)
    const second = service.grant('t2', display)
    first.open('r1')
    second.open('r2')
    const seen = await first.observe('r1')
    await first.act('r1', seen.id, { kind: 'click', x: 1, y: 1 })
    // The second thread's look waits in line instead of being refused.
    let looked = false
    const waiting = second.observe('r2').then((frame) => {
      looked = true
      return frame
    })
    await settle()
    expect(looked).toBe(false)
    expect(service.holds().get('t2')).toEqual({ kind: 'screen', position: 2 })
    expect(changes).toHaveBeenCalled()
    service.endRun('t1', 'r1')
    const frame = await waiting
    expect(service.holds().size).toBe(0)
    await second.act('r2', frame.id, { kind: 'click', x: 2, y: 2 })
    expect(performed.map((entry) => entry.action)).toEqual([
      { kind: 'click', x: 1, y: 1 },
      { kind: 'click', x: 2, y: 2 },
    ])
  })

  it('names the app a thread waits for, while other apps run side by side', async () => {
    const { fake } = backend()
    const service = new ComputerService(fake)
    const notes = { ...display, target: { id: 'app:Notes', kind: 'app' as const, name: 'Notes' } }
    const mail = { ...display, target: { id: 'app:Mail', kind: 'app' as const, name: 'Mail' } }
    const a = service.grant('a', notes)
    const b = service.grant('b', notes)
    const c = service.grant('c', mail)
    for (const [session, run] of [
      [a, 'ra'],
      [b, 'rb'],
      [c, 'rc'],
    ] as const)
      session.open(run)
    await a.observe('ra')
    void b.observe('rb').catch(() => {})
    await c.observe('rc')
    await settle()
    expect(service.holds().get('b')).toEqual({ kind: 'app', app: 'Notes', position: 2 })
    expect(service.holds().has('c')).toBe(false)
    service.revoke('b')
    expect(service.holds().size).toBe(0)
  })

  it('keeps the person in charge: their click goes through and the waiting thread keeps waiting', async () => {
    const { fake, performed } = backend()
    const service = new ComputerService(fake)
    const first = service.grant('t1', display)
    const second = service.grant('t2', display)
    first.open('r1')
    second.open('r2')
    await first.observe('r1')
    let looked = false
    void second.observe('r2').then(() => (looked = true))
    first.takeControl('phone')
    await first.humanInput('phone', first.state.generation, { kind: 'click', x: 5, y: 5 })
    await settle()
    expect(performed.at(-1)).toEqual({ action: { kind: 'click', x: 5, y: 5 }, byPerson: true })
    expect(looked).toBe(false)
    expect(service.holds().get('t2')).toEqual({ kind: 'screen', position: 2 })
  })

  it('tells the agent when its wait ran out and what to do next', async () => {
    const { fake } = backend()
    const service = new ComputerService(fake)
    const first = service.grant('t1', display)
    const second = service.grant('t2', display)
    first.open('r1')
    second.open('r2')
    await first.observe('r1')
    second.claimWaitMs = 20
    await expect(second.observe('r2')).rejects.toThrow(/kept the main display busy.*stopped waiting/)
    expect(service.holds().size).toBe(0)
  })

  it('stops waiting when the tool call is cancelled or the run is stopped', async () => {
    const { fake } = backend()
    const service = new ComputerService(fake)
    const first = service.grant('t1', display)
    const second = service.grant('t2', display)
    first.open('r1')
    second.open('r2')
    await first.observe('r1')
    const abort = new AbortController()
    const cancelled = second.observe('r2', abort.signal)
    abort.abort()
    await expect(cancelled).rejects.toThrow(/cancelled while it waited/)
    const stopped = second.observe('r2')
    service.endRun('t2', 'r2')
    await expect(stopped).rejects.toThrow(/ended while it waited/)
  })

  it('does not act on an old picture after waiting: the action is held back and the agent looks again', async () => {
    const { fake, performed } = backend()
    let clock = 1000
    const service = new ComputerService(fake, () => clock)
    const first = service.grant('t1', display)
    const second = service.grant('t2', display)
    first.open('r1')
    second.open('r2')
    const old = await first.observe('r1')
    // The first thread thinks past the idle window; the second takes the display meanwhile.
    clock += CLAIM_IDLE_MS + 1
    await second.observe('r2')
    const action = first.act('r1', old.id, { kind: 'click', x: 1, y: 1 })
    await settle()
    expect(service.holds().get('t1')).toEqual({ kind: 'screen', position: 2 })
    service.endRun('t2', 'r2')
    await expect(action).rejects.toBeInstanceOf(ComputerWaited)
    expect(performed).toHaveLength(0)
  })
})
