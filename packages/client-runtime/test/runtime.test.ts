import { BANNERS_HEADER } from '@ramu/contracts'
import { afterEach, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeHostSockets, forgetHostSocket, isNamedPipe, runtimeInvoke, runtimeSocket, subscribeRuntime } from '../src'
import { localSocketUrl } from '../src/localSocket'
import { socketHost } from './support/socketHost'

const dirs: string[] = [],
  hosts: Awaited<ReturnType<typeof socketHost>>[] = []
afterEach(async () => {
  closeHostSockets()
  for (const host of hosts.splice(0)) await host.close()
  dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true }))
  dirs.length = 0
})

it('derives a short, stable socket path per profile', () => {
  expect(runtimeSocket('/a')).toBe(runtimeSocket('/a'))
  expect(runtimeSocket('/a')).not.toBe(runtimeSocket('/b'))
  expect(runtimeSocket('/a'.repeat(200)).length).toBeLessThan(100)
  expect(runtimeSocket('C:\\Users\\me\\AppData\\Roaming\\Ramu', 'win32')).toMatch(/^\\\\\.\\pipe\\ramu-[0-9a-f]{20}$/)
  expect(runtimeSocket('/a', 'win32')).not.toBe(runtimeSocket('/b', 'win32'))
})

it('addresses a named pipe without the slashes a socket file takes, which a URL would refuse before a backslash', () => {
  const pipe = runtimeSocket('C:\\Users\\me\\Ramu', 'win32')
  expect(isNamedPipe(pipe)).toBe(true)
  expect(isNamedPipe('/tmp/ramu-501-abc.sock')).toBe(false)
  expect(localSocketUrl('/tmp/ramu-501-abc.sock')).toBe('ws+unix:///tmp/ramu-501-abc.sock')
  expect(new URL(`${localSocketUrl(pipe)}:/socket?catchup=1`).pathname).toBe(`${pipe}:/socket`)
})

it('invokes over the service socket on this machine', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-rt-'))
  dirs.push(dir)
  // The service's own choice of address: a socket file, or a named pipe on Windows, which cannot listen on a file.
  const path = runtimeSocket(dir)
  const running = await socketHost({ unix: path, answer: (call) => ({ method: call.method, args: call.args.length }) })
  hosts.push(running)
  expect(await runtimeInvoke(path, 'x.y', [undefined, 1])).toEqual({ method: 'x.y', args: 2 })
})

it('fails at once with the connection error when nothing listens, so the app can start its service', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-rt-'))
  dirs.push(dir)
  const started = Date.now()
  await expect(runtimeInvoke(runtimeSocket(join(dir, 'missing')), 'background.status')).rejects.toMatchObject({
    code: 'ENOENT',
  })
  expect(Date.now() - started).toBeLessThan(2000)
})

it.skipIf(process.platform === 'win32')(
  'refuses a socket path that is not a socket of this account instead of talking to it',
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ramu-rt-'))
    dirs.push(dir)
    const path = runtimeSocket(join(dir, 'squatted'))
    writeFileSync(path, '')
    try {
      await expect(runtimeInvoke(path, 'background.status')).rejects.toMatchObject({ code: 'EACCES' })
    } finally {
      rmSync(path, { force: true })
    }
  },
)

const host = async (options?: Parameters<typeof socketHost>[0]) => {
  const running = await socketHost(options)
  hosts.push(running)
  return running
}

it('sends the operation key only when the caller gives one', async () => {
  const running = await host({ answer: (call) => call })
  const call = async (options?: { operationKey: string }) =>
    (await runtimeInvoke(running.endpoint, 'x.y', [], options)) as { operationKey?: string }
  expect((await call()).operationKey).toBeUndefined()
  expect((await call({ operationKey: 'op-12345678' })).operationKey).toBe('op-12345678')
})

it('carries every call over one socket and surfaces host errors', async () => {
  const running = await host({
    answer: (call) => {
      if (call.method === 'fail') throw new Error('nope')
      return { method: call.method }
    },
  })
  expect(((await runtimeInvoke(running.endpoint, 'ok')) as { method: string }).method).toBe('ok')
  await expect(runtimeInvoke(running.endpoint, 'fail')).rejects.toThrow('nope')
  await runtimeInvoke(running.endpoint, 'ok')
  expect(running.connections).toHaveLength(1)
})

it('reports a refused token, and a host with no socket, instead of falling back to another transport', async () => {
  const running = await host()
  await expect(runtimeInvoke({ ...running.endpoint, token: 'wrong' }, 'ok')).rejects.toThrow(/access token/)
  const old = await host({ refuse: 404 })
  await expect(runtimeInvoke(old.endpoint, 'ok')).rejects.toThrow(/Cannot connect to this host/)
})

it('streams events and reports connection state', async () => {
  const running = await host()
  const seen: string[] = []
  const stop = subscribeRuntime(running.endpoint, (channel) => seen.push(channel))
  await expect.poll(() => seen).toEqual(['background:connection'])
  running.push('background:changed')
  await expect.poll(() => seen).toEqual(['background:connection', 'background:changed'])
  stop()
})

it('flags a restart only when the host announces a different run after reconnecting', async () => {
  let connections = 0
  const running = await host({ epoch: () => (connections++ < 2 ? 'run-a' : 'run-b') })
  const seen: { channel: string; payload: { connected?: boolean; restarted?: boolean } }[] = []
  const stop = subscribeRuntime(running.endpoint, (channel, payload) =>
    seen.push({ channel, payload: payload as { connected?: boolean; restarted?: boolean } }),
  )
  await expect.poll(() => running.open()).toBe(1)
  running.drop()
  // The same run again is a reconnect, not a restart.
  await expect.poll(() => connections, { timeout: 6000 }).toBe(2)
  await expect.poll(() => running.open(), { timeout: 6000 }).toBe(1)
  expect(seen.some((item) => item.payload.restarted)).toBe(false)
  running.drop()
  await expect.poll(() => seen.some((item) => item.payload.restarted), { timeout: 8000 }).toBe(true)
  expect(seen.every((item) => item.channel === 'background:connection')).toBe(true)
  expect(seen.filter((item) => item.payload.restarted)).toHaveLength(1)
  stop()
}, 25000)

it('keeps hearing the service on this machine after a caller forgets its socket during a restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-rt-restart-'))
  dirs.push(dir)
  const path = runtimeSocket(dir)
  const first = await socketHost({ unix: path, epoch: () => 'run-a' })
  const seen: { channel: string; payload: { connected?: boolean; restarted?: boolean } }[] = []
  const stop = subscribeRuntime(path, (channel, payload) =>
    seen.push({ channel, payload: payload as { connected?: boolean; restarted?: boolean } }),
  )
  await expect.poll(() => seen.some((item) => item.payload.connected)).toBe(true)
  await first.close()
  // What the app does while it waits for the old service to exit and polls for the new one.
  forgetHostSocket({ kind: 'socket', path })
  await expect(runtimeInvoke(path, 'x.y')).rejects.toMatchObject({ code: expect.stringMatching(/ENOENT|ECONNREFUSED/) })
  const second = await host({ unix: path, epoch: () => 'run-b' })
  // Polled as the app polls for its new service: a call that finds nothing listening starts a fresh connection.
  await expect
    .poll(
      () =>
        runtimeInvoke(path, 'x.y').then(
          () => true,
          () => false,
        ),
      { interval: 100 },
    )
    .toBe(true)
  await expect.poll(() => seen.some((item) => item.payload.restarted)).toBe(true)
  second.push('background:changed')
  await expect.poll(() => seen.some((item) => item.channel === 'background:changed')).toBe(true)
  // The stream and the calls share the new connection.
  expect(second.upgrades).toHaveLength(1)
  stop()
})

it('stops retrying when the server rejects the token, so a revoked device is not locked out of pairing', async () => {
  const running = await host()
  const seen: { connected: boolean; rejected?: boolean }[] = []
  const stop = subscribeRuntime({ ...running.endpoint, token: 'revoked' }, (_channel, payload) =>
    seen.push(payload as { connected: boolean; rejected?: boolean }),
  )
  await expect.poll(() => seen).toEqual([{ connected: false, rejected: true }])
  await new Promise((resolve) => setTimeout(resolve, 1500))
  expect(running.upgrades).toHaveLength(1)
  stop()
})

it('retries a refusing host with growing delays', async () => {
  const running = await host({ refuse: 503 })
  const stop = subscribeRuntime(running.endpoint, () => {})
  await new Promise((resolve) => setTimeout(resolve, 3500))
  stop()
  // Delays of 0.5-1 s then 1-2 s: attempts near 0, 0.75 and 2.25 s. A fixed one-second retry would make four or five.
  expect(running.upgrades.length).toBeGreaterThanOrEqual(2)
  expect(running.upgrades.length).toBeLessThanOrEqual(4)
})

it('binds a private desktop identity only to its local socket, never to a remote host', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-browser-stream-'))
  dirs.push(dir)
  const local = await socketHost({ unix: runtimeSocket(dir) })
  hosts.push(local)
  const remote = await host()
  const localStop = subscribeRuntime(runtimeSocket(dir), () => {}, undefined, {
    localClientId: 'desktop-1',
    banners: true,
  })
  await expect.poll(() => local.upgrades.length).toBe(1)
  const remoteStop = subscribeRuntime(remote.endpoint, () => {}, undefined, {
    localClientId: 'desktop-1',
    presencePort: 4321,
    banners: true,
  })
  try {
    await expect.poll(() => remote.upgrades.length).toBe(1)
    expect(local.upgrades[0]!['x-ramu-desktop-client']).toBe('desktop-1')
    expect(remote.upgrades[0]!['x-ramu-desktop-client']).toBeUndefined()
    expect(remote.upgrades[0]!['x-ramu-presence-port']).toBe('4321')
    // Each host learns that this app answers for its banners.
    expect([local, remote].map(({ upgrades }) => upgrades[0]![BANNERS_HEADER])).toEqual(['1', '1'])
  } finally {
    localStop()
    remoteStop()
  }
})
