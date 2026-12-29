import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generateKeyPairSync, verify } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import type { WorkClock } from '@ramu/shared/chat/turnPauses'
import {
  apnsAuthorization,
  MobileLiveActivities,
  SETTLE_MS,
  type LiveActivitySender,
} from '../src/remote/mobileLiveActivity'

const directories: string[] = [],
  services: MobileLiveActivities[] = []
afterEach(() => {
  services.forEach((s) => s.dispose())
  services.length = 0
  directories.forEach((p) => rmSync(p, { recursive: true, force: true }))
  directories.length = 0
  vi.useRealTimers()
})
function fixture(enabled: boolean | (() => boolean) = true) {
  const directory = mkdtempSync(join(tmpdir(), 'ramu-activity-'))
  directories.push(directory)
  const path = join(directory, 'activities.json')
  const devices = [{ id: 'phone-a' }, { id: 'phone-b' }]
  const counts: { running: number; needsInput: number; clocks?: WorkClock[] } = { running: 2, needsInput: 0 }
  const sender = vi.fn<LiveActivitySender>(async () => ({ status: 200 }))
  const service = new MobileLiveActivities(
    path,
    () => devices,
    () => counts,
    sender,
    () => (typeof enabled === 'function' ? enabled() : enabled),
  )
  services.push(service)
  const registration = {
    activityId: 'activity-a',
    token: 'a'.repeat(64),
    computerId: 'computer-a',
    startedAt: Date.now(),
    locale: 'en' as const,
    environment: 'sandbox' as const,
  }
  return { path, devices, counts, sender, service, registration }
}
it('signs an Apple ES256 JWT with a raw 64-byte signature and correct claims', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ramu-apns-'))
  directories.push(directory)
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const keyPath = join(directory, 'key.p8')
  writeFileSync(keyPath, privateKey.export({ format: 'pem', type: 'pkcs8' }))
  const jwt = apnsAuthorization(
    { keyPath, keyId: 'ABCDEFGHIJ', teamId: '0123456789', bundleId: 'com.akalstack.ramu' },
    1_000_000,
  )
  const [header, claims, signature] = jwt.split('.') as [string, string, string]
  expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toEqual({ alg: 'ES256', kid: 'ABCDEFGHIJ' })
  expect(JSON.parse(Buffer.from(claims, 'base64url').toString())).toEqual({ iss: '0123456789', iat: 1000 })
  expect(Buffer.from(signature, 'base64url')).toHaveLength(64)
  expect(
    verify(
      'sha256',
      Buffer.from(`${header}.${claims}`),
      { key: publicKey, dsaEncoding: 'ieee-p1363' },
      Buffer.from(signature, 'base64url'),
    ),
  ).toBe(true)
})
it('requires a paired owner, normalizes tokens and discards extra registration fields', async () => {
  const f = fixture()
  await expect(f.service.register('unknown', f.registration)).rejects.toThrow('paired')
  await expect(
    f.service.register('phone-a', { ...f.registration, activityId: undefined } as unknown as typeof f.registration),
  ).rejects.toThrow('Invalid')
  await f.service.register('phone-a', {
    ...f.registration,
    token: f.registration.token.toUpperCase(),
    secret: 'private transcript',
  } as typeof f.registration)
  expect(readFileSync(f.path, 'utf8')).not.toContain('secret')
  await expect(f.service.register('phone-b', { ...f.registration, activityId: 'activity-b' })).rejects.toThrow(
    'another paired',
  )
  f.service.remove('phone-b', f.registration.activityId)
  expect(JSON.parse(readFileSync(f.path, 'utf8'))).toHaveLength(1)
})
it('sends only status, deduplicates unchanged work and ends completed activity', async () => {
  vi.useFakeTimers()
  const f = fixture()
  await f.service.register('phone-a', f.registration)
  await f.service.flush()
  await f.service.flush()
  expect(f.sender).toHaveBeenCalledTimes(1)
  let push = f.sender.mock.calls[0]![0]
  expect(push.event).toBe('update')
  expect(push.staleDate).toBeGreaterThan(Date.now() / 1000)
  expect(JSON.parse(push.props)).toEqual({
    running: 2,
    waiting: 0,
    startedAt: f.registration.startedAt,
    updatedAt: expect.any(Number),
    locale: 'en',
    tone: 'working',
  })
  expect(Buffer.byteLength(JSON.stringify(push))).toBeLessThan(4096)
  expect(JSON.stringify(push)).not.toContain('computer-a')
  f.counts.needsInput = 1
  await f.service.flush()
  expect(JSON.parse(f.sender.mock.calls[1]![0].props)).toMatchObject({
    tone: 'attention',
    need: 'input',
  })
  f.counts.running = 0
  f.counts.needsInput = 0
  // Nothing running for a moment (a steer, the gap between turns) is not the end of the work.
  await f.service.flush()
  expect(f.sender).toHaveBeenCalledTimes(2)
  f.counts.running = 1
  await f.service.flush()
  f.counts.running = 0
  await f.service.flush()
  expect(f.sender.mock.calls.slice(2).map(([p]) => p.event)).not.toContain('end')
  vi.setSystemTime(Date.now() + SETTLE_MS)
  await f.service.flush()
  push = f.sender.mock.calls.at(-1)![0]
  expect(push.event).toBe('end')
  // The finished activity leaves the Lock Screen after a few minutes, not hours later, and carries no counts.
  expect(push.dismissalDate).toBeGreaterThanOrEqual(Math.floor(Date.now() / 1000) + 239)
  expect(push.dismissalDate).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 241)
  expect(JSON.parse(push.props)).toMatchObject({ running: 0, waiting: 0, tone: 'done' })
  expect(JSON.parse(push.props).rows).toBeUndefined()
  const sent = f.sender.mock.calls.length
  await f.service.flush()
  expect(f.sender).toHaveBeenCalledTimes(sent)
})
it('writes its file only when something in it changed', async () => {
  const f = fixture()
  await f.service.register('phone-a', f.registration)
  await f.service.flush()
  writeFileSync(f.path, 'untouched')
  await f.service.flush()
  expect(readFileSync(f.path, 'utf8')).toBe('untouched')
  f.counts.needsInput = 1
  await f.service.flush()
  expect(JSON.parse(readFileSync(f.path, 'utf8'))).toHaveLength(1)
})
it('immediately dismisses revoked or expired activities', async () => {
  vi.useFakeTimers()
  const f = fixture()
  await f.service.register('phone-a', f.registration)
  f.devices.splice(0, 1)
  await f.service.flush()
  expect(f.sender.mock.calls[0]![0].dismissalDate).toBe(0)
  await f.service.register('phone-b', { ...f.registration, activityId: 'activity-b' })
  vi.setSystemTime(Date.now() + 8 * 60 * 60_000)
  await f.service.flush()
  expect(f.sender.mock.calls[1]![0].event).toBe('end')
  expect(f.sender.mock.calls[1]![0].dismissalDate).toBe(0)
})
it('retries failed completion deliveries and drops invalidated APNs tokens', async () => {
  vi.useFakeTimers()
  const f = fixture()
  await f.service.register('phone-a', f.registration)
  f.counts.running = 0
  await f.service.flush()
  vi.setSystemTime(Date.now() + SETTLE_MS)
  f.sender.mockResolvedValueOnce({ status: 503 })
  await f.service.flush()
  expect(JSON.parse(readFileSync(f.path, 'utf8'))).toHaveLength(1)
  await f.service.flush()
  expect(JSON.parse(readFileSync(f.path, 'utf8'))).toHaveLength(0)
  f.counts.running = 1
  await f.service.register('phone-a', f.registration)
  f.sender.mockResolvedValueOnce({ status: 410 })
  await f.service.flush()
  expect(JSON.parse(readFileSync(f.path, 'utf8'))).toHaveLength(0)
})
it('leaves background registration disabled without host credentials', async () => {
  const f = fixture(false)
  expect(await f.service.register('phone-a', f.registration)).toEqual({ enabled: false })
  await f.service.flush()
  expect(f.sender).not.toHaveBeenCalled()
})

it('never starts an activity itself', async () => {
  vi.useFakeTimers()
  const directory = mkdtempSync(join(tmpdir(), 'ramu-activity-'))
  const path = join(directory, 'activities.json')
  const sender = vi.fn(async () => ({ status: 200 }))
  const service = new MobileLiveActivities(
    path,
    () => [{ id: 'phone-a' }],
    () => ({ running: 2, needsInput: 0 }),
    sender,
    () => true,
  )
  vi.setSystemTime(Date.now() + 60_000)
  await service.flush()
  expect(sender).not.toHaveBeenCalled()
  service.dispose()
  rmSync(directory, { recursive: true, force: true })
})

it('stops using a route that cannot send, so the phone keeps its own updates meanwhile', async () => {
  vi.useFakeTimers()
  const f = fixture()
  await f.service.register('phone-a', f.registration)
  f.sender.mockResolvedValueOnce({ status: 503, reason: 'LinkUnavailable' })
  await f.service.flush()
  expect(await f.service.available()).toBe(false)
  expect(await f.service.register('phone-a', f.registration)).toEqual({ enabled: false })
  vi.setSystemTime(Date.now() + 11 * 60_000)
  expect(await f.service.available()).toBe(true)
})

it('sends through Ramu Link with the host account, and reports a signed-out host as refused', async () => {
  const { createLinkLiveActivitySender } = await import('../src/remote/mobileLiveActivity')
  const fetcher = vi.fn(async () => Response.json({ status: 410, reason: 'Unregistered' }))
  const push = { token: 'a'.repeat(64), environment: 'production' as const, event: 'update' as const, props: '{}' }
  expect(await createLinkLiveActivitySender(async () => null, fetcher as never)(push)).toEqual({ status: 401 })
  expect(fetcher).not.toHaveBeenCalled()
  expect(await createLinkLiveActivitySender(async () => 'session', fetcher as never)(push)).toEqual({
    status: 410,
    reason: 'Unregistered',
  })
  const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
  expect(url).toBe('https://ramu-link.akalstack.com/v1/live-activities')
  expect(init.headers).toMatchObject({ Authorization: 'Bearer session' })
  expect(JSON.parse(String(init.body))).toEqual(push)
})

it("pushes the turn's own clock, moved on by what it waited out", async () => {
  const f = fixture()
  await f.service.register('phone-a', f.registration)
  const since = Date.now() - 60_000
  f.counts.clocks = [{ since }]
  await f.service.flush()
  f.counts.clocks = [{ since, worked: 45_000, why: 'room' }]
  await f.service.flush()
  f.counts.clocks = [{ since: since + 5_000 }]
  await f.service.flush()
  const shown = f.sender.mock.calls.map(([push]) => JSON.parse(push.props))
  expect(shown[0]).toMatchObject({ startedAt: since })
  expect(shown[0].still).toBeUndefined()
  expect(shown[1]).toMatchObject({ still: '45s' })
  expect(shown[2]).toMatchObject({ startedAt: since + 5_000 })
})
