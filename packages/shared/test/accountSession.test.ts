import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AccountSession, SESSION_RENEWAL, type SavedSession } from '../src/accountSession'
import { fakeSessionService } from './fakeSessionService'

const HOUR = 60 * 60_000
const DAY = 24 * HOUR
const OLD = 'a'.repeat(64)

type Fault = 'offline' | 'lost' | number | null

/** A device whose storage outlives it: `restart()` is a new process over the same storage. */
function device(saved: SavedSession | null = { token: OLD, savedAt: Date.now() }) {
  const service = fakeSessionService(OLD)
  const storage = { saved, failing: false }
  const warnings: string[] = []
  const state = { ended: 0, byCopy: null as boolean | null }
  /** `lost`: the account did it and the answer never came. A number answers instead of the account. */
  let fault: (path: string, token: string) => Fault = () => null
  const start = () =>
    new AccountSession({
      read: async () => structuredClone(storage.saved),
      write: async (session) => {
        if (storage.failing) throw new Error('locked')
        storage.saved = structuredClone(session)
      },
      ended: async (byCopy) => {
        storage.saved = null
        state.ended++
        state.byCopy = byCopy
      },
      send: async (_method, path, token, body) => {
        const wrong = fault(path, token)
        if (wrong === 'offline') throw new TypeError('fetch failed')
        const status = typeof wrong === 'number' ? wrong : service.answer(path, token, body)
        if (wrong === 'lost') throw new TypeError('connection reset')
        return new Response(JSON.stringify(path === '/api/me' ? { id: 'u1' } : { renewed: status === 200 }), { status })
      },
      random: async (bytes) => new Uint8Array(randomBytes(bytes)),
      warn: (message) => warnings.push(message),
    })
  return {
    service,
    storage,
    warnings,
    state,
    start,
    fault: (rule: typeof fault) => {
      fault = rule
    },
  }
}
const onRenew = (wrong: Fault) => (path: string) => (path === '/api/session/renew' ? wrong : null)

beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'] }))
afterEach(() => void vi.useRealTimers())
const pass = (ms: number) => vi.setSystemTime(Date.now() + ms)

it('renews after 30 days, keeps only the new token, and goes on doing so past the year', async () => {
  const made = device()
  const session = made.start()
  await session.renew()
  expect(made.service.seen).toEqual([])
  for (let month = 0; month < 14; month++) {
    const before = made.storage.saved!.token
    pass(SESSION_RENEWAL.everyMs)
    await session.renew()
    const { token, next } = made.storage.saved!
    expect(token).toMatch(/^[0-9a-f]{64}$/)
    expect(token).not.toBe(before)
    expect(next).toBeUndefined()
    expect(await session.token()).toBe(token)
    expect(made.service.current()).toBe(token)
  }
  expect(made.state.ended).toBe(0)
})

it('renews a sign-in saved before renewing began, or under a clock that was ahead', async () => {
  for (const savedAt of [undefined, Date.now() + 400 * DAY]) {
    const made = device({ token: OLD, ...(savedAt ? { savedAt } : {}) })
    await made.start().renew()
    expect(made.storage.saved).toEqual({ token: made.service.current(), savedAt: Date.now() })
    expect(made.storage.saved!.token).not.toBe(OLD)
  }
})

it('sends nothing before the new token is saved', async () => {
  const made = device({ token: OLD })
  made.storage.failing = true
  const session = made.start()
  await session.renew()
  expect(made.service.seen).toEqual([])
  expect(await session.token()).toBe(OLD)
  expect(made.warnings).toHaveLength(1)
})

it('finishes a renewal whose answer was lost, with the token it saved', async () => {
  const made = device({ token: OLD })
  made.fault(onRenew('lost'))
  const session = made.start()
  await session.renew()
  const next = made.storage.saved!.token
  expect(next).not.toBe(OLD)
  expect(made.storage.saved!.next).toBeUndefined()
  expect(await session.token()).toBe(next)
  expect(made.service.current()).toBe(next)
  // The old one was sent for the renewal alone.
  expect(made.service.seen.filter((entry) => entry.token === OLD)).toHaveLength(1)
})

it('asks again with the same token when the renewal never reached the account', async () => {
  for (const wrong of ['offline', 429, 500, 503] as const) {
    const made = device({ token: OLD })
    made.fault(onRenew(wrong))
    const session = made.start()
    await session.renew()
    const next = made.storage.saved!.next!
    expect(await session.token()).toBe(OLD)
    made.fault(() => null)
    pass(SESSION_RENEWAL.retryMs)
    expect(await session.token()).toBe(next)
    expect(made.state.ended).toBe(0)
  }
})

it('never uses the old token while it is not known whether the new one was used', async () => {
  const made = device({ token: OLD })
  // The first use of the new token arrives, its answer does not.
  made.fault((path) => (path === '/api/me' ? 'lost' : null))
  const session = made.start()
  await session.renew()
  const next = made.storage.saved!.next!
  expect(made.service.current()).toBe(next)
  pass(HOUR)
  for (const wrong of ['offline', 500] as const) {
    made.fault(() => wrong)
    const from = made.service.seen.length
    await expect(session.token()).rejects.toThrow(/cannot be reached/)
    await expect(made.start().token()).rejects.toThrow(/cannot be reached/)
    expect(made.service.seen.slice(from).some((entry) => entry.token === OLD)).toBe(false)
  }
  made.fault(() => null)
  expect(await session.token()).toBe(next)
  expect(made.state.ended).toBe(0)
})

it('stays signed in when the first use of the new token lost its answer and the app starts much later', async () => {
  const made = device({ token: OLD })
  made.fault((path) => (path === '/api/me' ? 'lost' : null))
  await made.start().renew()
  const next = made.storage.saved!.next!
  expect(made.storage.saved!.token).toBe(OLD)
  expect(made.service.current()).toBe(next)
  made.fault(() => null)
  pass(3 * HOUR)
  const from = made.service.seen.length
  const session = made.start()
  // A request and a refusal of an older one, both at once and before anything is settled.
  const [token, refused] = await Promise.all([session.token(), session.refused(OLD)])
  expect(token).toBe(next)
  expect(refused).toEqual({ token: next, ended: false })
  expect(made.service.seen.slice(from).some((entry) => entry.token === OLD)).toBe(false)
  expect(made.service.current()).toBe(next)
  expect(made.state.ended).toBe(0)
})

it('gives out no token after an unanswered renewal until the account says which one it knows', async () => {
  const made = device({ token: OLD })
  made.fault(() => 'offline')
  const session = made.start()
  await session.renew()
  for (const wrong of ['offline', 429, 503] as const) {
    made.fault(() => wrong)
    await expect(session.token()).rejects.toThrow(/cannot be reached/)
    expect(await session.refused(OLD)).toEqual({ ended: false })
  }
  expect(made.service.seen).toEqual([])
  made.fault(() => null)
  expect(await session.token()).toBeTruthy()
  expect(made.state.ended).toBe(0)
})

it('goes on after a stop at any point between saving and using the new token', async () => {
  const next = 'b'.repeat(64)
  const stops: ((service: ReturnType<typeof fakeSessionService>) => void)[] = [
    () => {},
    (service) => service.answer('/api/session/renew', OLD, { token: next }),
    (service) => {
      service.answer('/api/session/renew', OLD, { token: next })
      service.answer('/api/me', next)
    },
  ]
  for (const stopped of stops) {
    const made = device({ token: OLD, savedAt: Date.now(), next })
    stopped(made.service)
    pass(DAY)
    expect(await made.start().token()).toBe(next)
    expect(made.storage.saved).toEqual({ token: next, savedAt: Date.now() })
    expect(made.service.current()).toBe(next)
  }
})

it('keeps the current token and tries tomorrow when the account cannot renew yet', async () => {
  const made = device({ token: OLD })
  made.fault(onRenew(404))
  const session = made.start()
  await session.renew()
  expect(made.storage.saved).toEqual({ token: OLD })
  expect(await session.token()).toBe(OLD)
  expect(made.warnings).toEqual([])
  made.fault(() => null)
  await session.renew()
  expect(await session.token()).toBe(OLD)
  pass(DAY)
  await session.renew()
  expect(await session.token()).toBe(made.service.current())
  expect(made.service.current()).not.toBe(OLD)
})

it('never signs out over a renewal the account refuses, and notes it without a token', async () => {
  for (const status of [400, 403]) {
    const made = device({ token: OLD })
    made.fault(onRenew(status))
    const session = made.start()
    await session.renew()
    expect(made.storage.saved).toEqual({ token: OLD })
    expect(await session.token()).toBe(OLD)
    expect(made.warnings).toHaveLength(1)
    expect(made.warnings[0]).not.toMatch(/[0-9a-f]{32}/)
    expect(made.state.ended).toBe(0)
  }
})

it('uses the new token after a 409', async () => {
  const next = 'b'.repeat(64)
  const made = device({ token: OLD, next })
  let asked = 0
  // The first look says the new token is unknown; by the renewal it was taken and used.
  made.fault((path) => (path === '/api/me' && !asked++ ? 401 : null))
  made.service.answer('/api/session/renew', OLD, { token: next })
  made.service.answer('/api/me', next)
  expect(await made.start().token()).toBe(next)
  expect(made.state.ended).toBe(0)
})

it('renews once however many ask at once', async () => {
  const made = device({ token: OLD })
  const session = made.start()
  const tokens = await Promise.all([session.renew(), session.token(), session.renew(), session.token()])
  expect(made.service.seen.filter((entry) => entry.path === '/api/session/renew')).toHaveLength(1)
  expect(tokens[3]).toBe(made.service.current())
  await session.renew()
  expect(made.service.seen.filter((entry) => entry.path === '/api/session/renew')).toHaveLength(1)
})

it('goes on with the new token when the current one passes its year while one is saved', async () => {
  const next = 'b'.repeat(64)
  for (const used of [true, false]) {
    const made = device({ token: OLD, savedAt: Date.now(), next })
    if (!used) pass(10 * DAY)
    made.service.answer('/api/session/renew', OLD, { token: next })
    if (used) made.service.answer('/api/me', next)
    pass(used ? 360 * DAY : 356 * DAY)
    expect(await made.start().token()).toBe(next)
    expect(made.service.current()).toBe(next)
    expect(made.state.ended).toBe(0)
  }
})

it('ends only when the account refuses both tokens', async () => {
  const next = 'b'.repeat(64)
  const over = device({ token: OLD, next })
  over.service.end()
  expect(await over.start().token()).toBeNull()
  expect(over.state.ended).toBe(1)

  // The new one alone refused is a renewal that never arrived.
  const fine = device({ token: OLD, next })
  expect(await fine.start().token()).toBe(next)

  // The old one refused, and no word about the new one.
  const unknown = device({ token: OLD, next })
  let asked = 0
  unknown.fault((path) => (path === '/api/session/renew' ? 401 : asked++ ? 'offline' : 401))
  await expect(unknown.start().token()).rejects.toThrow(/cannot be reached/)
  expect(unknown.state.ended).toBe(0)
  expect(unknown.storage.saved).toEqual({ token: OLD, next })
})

/** The sign-outs the account was sent, by token. */
const signOuts = (made: ReturnType<typeof device>) =>
  made.service.seen.filter((entry) => entry.path === '/api/auth/sign-out').map((entry) => entry.token)

it('ends the sign-in for a copy that renewed it first, with one last use of the old token', async () => {
  const copied = 'c'.repeat(64)
  for (const next of [undefined, 'b'.repeat(64)]) {
    const made = device({ token: OLD, ...(next ? { next } : {}) })
    made.service.answer('/api/session/renew', OLD, { token: copied })
    made.service.answer('/api/me', copied)
    const session = made.start()
    await session.renew()
    expect(made.state).toEqual({ ended: 1, byCopy: true })
    expect(made.storage.saved).toBeNull()
    expect(signOuts(made)).toEqual([OLD])
    expect(made.service.answer('/api/me', copied)).toBe(401)
    // Nothing is left to send it again with.
    await session.renew()
    expect(await session.token()).toBeNull()
    expect(signOuts(made)).toEqual([OLD])
  }
})

it('is signed out with the notice whatever the last sign-out gets, and asks once', async () => {
  for (const wrong of ['offline', 401, 429, 500] as const) {
    const made = device({ token: OLD })
    let sent = 0
    made.fault((path) => {
      if (path === '/api/auth/sign-out') sent++
      return path === '/api/auth/sign-out' ? wrong : path === '/api/me' ? 401 : 409
    })
    const session = made.start()
    await session.renew()
    pass(DAY)
    await session.renew()
    expect(sent).toBe(1)
    expect(made.state).toEqual({ ended: 1, byCopy: true })
    expect(made.storage.saved).toBeNull()
  }
})

it('signs out at the account by itself in no other case', async () => {
  const answers = ['offline', 'lost', 200, 400, 401, 403, 404, 409, 429, 500, 503] as const
  for (const renewal of answers)
    for (const me of ['offline', 200, 401, 429, 500] as const)
      for (const next of [undefined, 'b'.repeat(64)]) {
        const made = device({ token: OLD, ...(next ? { next } : {}) })
        let sent = 0
        made.fault((path) => {
          if (path === '/api/auth/sign-out') sent++
          return path === '/api/session/renew' ? renewal : path === '/api/me' ? me : null
        })
        const session = made.start()
        await session.renew()
        await session.refused(OLD)
        const copied = renewal === 409 && me === 401
        expect([renewal, me, sent, made.state.byCopy === true]).toEqual([renewal, me, copied ? 1 : 0, copied])
      }
})

it('leaves a new sign-in alone when the old one turns out to be copied', async () => {
  const made = device({ token: OLD })
  const fresh = { token: 'd'.repeat(64), savedAt: Date.now() }
  let sent = 0
  made.fault((path) => {
    if (path === '/api/auth/sign-out') sent++
    if (path === '/api/me') made.storage.saved = fresh
    return path === '/api/me' ? 401 : 409
  })
  await made.start().renew()
  expect(made.storage.saved).toEqual(fresh)
  expect(made.state.ended).toBe(0)
  expect(sent).toBe(0)
})

it('answers a refused request with the token that holds, or the end of the sign-in', async () => {
  const made = device({ token: OLD })
  const session = made.start()
  await session.renew()
  const token = made.storage.saved!.token
  expect(await session.refused(OLD)).toEqual({ token, ended: false })
  // One 401 the account does not repeat.
  expect(await session.refused(token)).toEqual({ ended: false })
  made.fault(() => 'offline')
  expect(await session.refused(token)).toEqual({ ended: false })
  made.fault(() => null)
  made.service.end()
  expect(await Promise.all([session.refused(token), session.refused(token)])).toEqual([
    { ended: true },
    { ended: true },
  ])
  expect(made.state.ended).toBe(1)
})

it('tells a refusal while a renewal waits by both tokens', async () => {
  const made = device({ token: OLD })
  made.fault(onRenew(503))
  const session = made.start()
  await session.renew()
  const next = made.storage.saved!.next!
  made.fault(() => null)
  expect(await session.refused(OLD)).toEqual({ token: next, ended: false })
  expect(made.service.current()).toBe(next)
})

it('uses the new token at once when storing it fails, and after a restart too', async () => {
  const made = device({ token: OLD })
  made.fault((path) => {
    if (path === '/api/me') made.storage.failing = true
    return null
  })
  const session = made.start()
  await session.renew()
  const next = made.storage.saved!.next!
  expect(made.storage.saved!.token).toBe(OLD)
  expect(await session.token()).toBe(next)
  pass(DAY)
  expect(await made.start().token()).toBe(next)
  made.fault(() => null)
  made.storage.failing = false
  await session.renew()
  expect(made.storage.saved).toMatchObject({ token: next })
  expect(made.storage.saved!.next).toBeUndefined()
})

it('a renewal that finishes after signing out, or signing in again, changes nothing', async () => {
  for (const after of [null, { token: 'c'.repeat(64), savedAt: Date.now() }]) {
    const made = device({ token: OLD })
    const session = made.start()
    made.fault((path) => {
      if (path === '/api/me') made.storage.saved = structuredClone(after)
      return null
    })
    await session.renew()
    expect(made.storage.saved).toEqual(after)
    expect(await session.token()).toBe(after?.token ?? null)
  }
})

it('a sign-out during a write comes after it, and stays', async () => {
  const made = device({ token: OLD })
  const session = made.start()
  let out: Promise<void> | null = null
  made.fault((path) => {
    if (path === '/api/me')
      out ??= session.change(async () => {
        made.storage.saved = null
      })
    return null
  })
  await session.renew()
  await out
  expect(made.storage.saved).toBeNull()
  expect(made.state.ended).toBe(0)
})

it('asks about the new token again before a late first use of it can end the old one', async () => {
  const next = 'b'.repeat(64)
  const made = device({ token: OLD, next })
  made.fault(onRenew('offline'))
  const session = made.start()
  expect(await session.token()).toBe(OLD)
  made.fault(() => null)
  // The renewal and a question about the new token, both given up on, reach the account only now: its first use.
  made.service.answer('/api/session/renew', OLD, { token: next })
  made.service.answer('/api/me', next)
  for (let minute = 0; minute < 60; minute++) {
    expect(made.service.answer('/api/hosts', (await session.token())!)).toBe(200)
    pass(60_000)
  }
  expect(made.service.current()).toBe(next)
})

it('asks for a renewal once an hour at most, however often it is used meanwhile', async () => {
  const made = device({ token: OLD })
  const asked: number[] = []
  const session = made.start()
  made.fault((path) => {
    if (path === '/api/session/renew') asked.push(Date.now())
    return path === '/api/session/renew' ? 429 : null
  })
  await session.renew()
  for (let minute = 0; minute < 59; minute++) {
    pass(60_000)
    expect(await session.token()).toBe(OLD)
  }
  expect(asked).toHaveLength(1)
  pass(60_000)
  await session.token()
  pass(SESSION_RENEWAL.trustMs)
  await session.token()
  expect(asked).toHaveLength(2)
})

it('does not ask for a renewal at each refusal of a route at fault, and still finds the end', async () => {
  const made = device({ token: OLD })
  let renewals = 0
  made.fault((path) => {
    if (path === '/api/session/renew') renewals++
    return path === '/api/session/renew' ? 503 : null
  })
  const session = made.start()
  await session.renew()
  for (let half = 0; half < 118; half++) {
    pass(30_000)
    expect(await session.refused(OLD)).toEqual({ ended: false })
  }
  // The first, and one the refusals hurried.
  expect(renewals).toBe(2)
  made.fault(() => null)
  made.service.end()
  pass(SESSION_RENEWAL.retryMs)
  expect(await session.refused(OLD)).toEqual({ ended: true })
  expect(made.state.ended).toBe(1)
})

it('does not wait for years after a clock that was ahead is put right', async () => {
  const made = device({ token: OLD })
  const now = Date.now()
  vi.setSystemTime(now + 5 * 365 * DAY)
  made.fault(onRenew(404))
  const session = made.start()
  await session.renew()
  vi.setSystemTime(now)
  made.fault(() => null)
  await session.renew()
  expect(await session.token()).not.toBe(OLD)
  expect(await session.token()).toBe(made.service.current())
})

it('signs out with the token the account knows', async () => {
  const next = 'b'.repeat(64)
  const made = device()
  const session = made.start()
  expect(await session.lastToken({ token: OLD })).toBe(OLD)
  expect(await session.lastToken({ token: OLD, next })).toBe(OLD)
  made.fault(() => 'offline')
  expect(await session.lastToken({ token: OLD, next })).toBeNull()
  made.fault(() => null)
  made.service.answer('/api/session/renew', OLD, { token: next })
  expect(await session.lastToken({ token: OLD, next })).toBe(next)
})
