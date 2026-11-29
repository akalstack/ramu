import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'
import { processFor, screenElement, TestDevices } from '../src/testDevice/testDevices'
import { elementsText, parseSnapshot, type AgentDeviceSession } from '../src/testDevice/agentDevice'
import {
  chosenConfig,
  configValue,
  parseDoctor,
  SIMLOCK_CONFIG,
  simlockEnvironment,
  simlockToolDir,
  type SimlockHost,
} from '../src/testDevice/simlock'
import { avccUnits, FrameReader, parameterSets } from '../src/testDevice/deviceVideo'

vi.mock('../src/testDevice/simlock', async (original) => ({
  ...(await original<typeof import('../src/testDevice/simlock')>()),
  simlockInstalled: () => true,
}))

it('reads agent-device elements and lists them with refs and centres in screenshot pixels', () => {
  const elements = parseSnapshot(
    JSON.stringify({
      success: true,
      data: {
        nodes: [
          {
            ref: 'e1',
            kind: 'other',
            label: 'Settings',
            rect: { x: 0, y: 0, width: 402, height: 874 },
            depth: 0,
            hittable: false,
          },
          { ref: 'e7', kind: 'cell', label: 'General', rect: { x: 16, y: 300, width: 370, height: 52 }, depth: 2 },
          { ref: 'e9', kind: 'other', rect: { x: 0, y: 0, width: 1, height: 1 }, depth: 2, hittable: false },
          {
            ref: 'e16',
            kind: 'search',
            label: 'Search',
            editable: true,
            rect: { x: 10, y: 800, width: 380, height: 40 },
            depth: 1,
          },
        ],
      },
    }),
  )
  expect(elementsText(elements, 3)).toBe(
    [
      '@e1 other "Settings" @603,1311',
      '    @e7 cell "General" @603,978',
      '  @e16 search "Search" (editable) @600,2460',
    ].join('\n'),
  )
})

it('turns simlock doctor findings into checklist items per platform', () => {
  expect(
    parseDoctor(
      'Missing [android] android-jdk: sdkmanager cannot run\n' +
        JSON.stringify({
          findings: [
            {
              kind: 'prerequisite-missing',
              platform: 'android',
              prerequisite: 'android-jdk',
              message: 'No Java.',
              remedy: 'Install a JDK.',
            },
          ],
        }),
    ),
  ).toEqual([{ platform: 'android', item: 'android-jdk', message: 'No Java.', remedy: 'Install a JDK.' }])
})

let host: SimlockHost
let session: AgentDeviceSession
let requests: { path: string; init?: RequestInit; holder?: string }[]

beforeEach(() => {
  requests = []
  host = {
    ready: vi.fn(async () => {}),
    createToken: vi.fn(async () => ({ id: 'tok_a', secret: 'secret-a' })),
    revokeToken: vi.fn(async () => {}),
    doctor: vi.fn(async () => []),
    catalog: vi.fn(async () => ({
      platforms: [
        {
          platform: 'ios' as const,
          models: ['iPhone 18 Pro', 'iPhone 17', 'iPhone Duo'],
          runtimes: ['27.0'],
          modelRuntimes: { 'iPhone 18 Pro': ['27.0'], 'iPhone 17': ['27.0'], 'iPhone Duo': [] },
          classDefaults: { phone: 'iPhone 17' },
        },
      ],
    })),
    status: vi.fn(async () => ({ devices: [], leases: [], waiting: [], capacity: {} })),
    request: vi.fn(async (path: string, init?: RequestInit, holder?: string) => {
      requests.push({ path, init, holder })
      if (path === '/v1/leases')
        return new Response(JSON.stringify({ leases: [{ id: 'lease-1', deviceId: 'dev-1', ownerId: 'tok_a' }] }))
      return new Response('{}')
    }),
  } as unknown as SimlockHost
  session = {
    name: 'ramu-x',
    connect: vi.fn(async () => ({})),
    open: vi.fn(async () => ({ device_udid: 'UDID-1', lease: { device: { model: 'iPhone 17', osVersion: '27.0' } } })),
    snapshot: vi.fn(async () => []),
    close: vi.fn(async () => {}),
    command: vi.fn(async () => ({})),
  } as unknown as AgentDeviceSession
})

const devices = (patch: Partial<ConstructorParameters<typeof TestDevices>[1]> = {}) =>
  new TestDevices(() => true, { host, newSession: () => session, platform: 'darwin', arch: 'arm64', ...patch })

it('gives a thread its own device, found by the lease its token holds, on the platform default phone', async () => {
  const testDevices = devices()
  expect((await testDevices.status()).defaults.ios).toBe('iPhone 17')
  expect((await testDevices.status()).models.ios.map((model) => model.name)).toEqual(['iPhone 18 Pro', 'iPhone 17'])
  const opened = await testDevices.open('thread-a', { platform: 'ios' })
  expect(opened).toEqual({ name: 'iPhone 17 · iOS 27.0', platform: 'ios' })
  expect(session.open).toHaveBeenCalledWith({ platform: 'ios', model: 'iPhone 17' })
  expect((await testDevices.status()).inUse).toEqual([
    expect.objectContaining({ taskId: 'thread-a', name: 'iPhone 17 · iOS 27.0' }),
  ])
  await testDevices.rotate('thread-a', 'landscape-left')
  const rotate = requests.find((entry) => entry.path === '/v1/leases/lease-1/rotate')!
  expect(rotate.holder).toBe('secret-a')
  expect(JSON.parse(String(rotate.init?.body))).toEqual({ orientation: 'landscape_left' })
  await testDevices.releaseThread('thread-a')
  expect(session.close).toHaveBeenCalled()
  expect(host.revokeToken).toHaveBeenCalledWith('tok_a')
  expect((await testDevices.status()).inUse).toEqual([])
})

it('refuses what this host cannot run, before taking anything', async () => {
  const linux = devices({ platform: 'linux', arch: 'x64' })
  await expect(linux.open('thread-a', { platform: 'ios' })).rejects.toThrow(/only on a Mac/)
  expect((await linux.readiness()).ios.unsupported).toMatch(/only on a Mac/)
  expect(host.createToken).not.toHaveBeenCalled()
  await expect(devices({ platform: 'win32' }).open('thread-a', { platform: 'android' })).rejects.toThrow(
    /macOS and Linux/,
  )
})

it('says a platform needs a system to run when its tools pass but no model has one', async () => {
  vi.mocked(host.catalog).mockResolvedValue({
    platforms: [{ platform: 'ios', models: ['iPhone 17'], runtimes: [], modelRuntimes: { 'iPhone 17': [] } }],
  })
  vi.mocked(host.doctor).mockResolvedValue([
    { platform: 'android', item: 'android-cmdline-tools', message: 'No sdkmanager.', remedy: 'Install them.' },
  ])
  const { ios, android } = await devices().readiness()
  expect(ios).toEqual({ ready: false, missing: [expect.objectContaining({ item: 'ios-runtime' })] })
  expect(android.missing.map((entry) => entry.item)).toEqual(['android-cmdline-tools'])

  vi.mocked(host.catalog).mockRejectedValue(new Error('Simlock is restarting'))
  expect((await devices().readiness()).ios.ready).toBe(true)
})

it('gives back what it took when the device never arrives, and keeps app files inside the workspace', async () => {
  vi.mocked(session.open).mockRejectedValueOnce(new Error('No capacity'))
  const testDevices = devices()
  await expect(testDevices.open('thread-a', { platform: 'ios' })).rejects.toThrow('No capacity')
  expect(session.close).toHaveBeenCalled()
  expect(host.revokeToken).toHaveBeenCalledWith('tok_a')
  await testDevices.open('thread-a', { platform: 'ios' })
  const workspace = mkdtempSync(join(tmpdir(), 'ramu-ws-'))
  await expect(testDevices.install('thread-a', workspace, '/etc/hosts')).rejects.toThrow(/relative/)
  await expect(testDevices.install('thread-a', workspace, '../../etc/hosts')).rejects.toThrow()
})

it('shows a waiting thread its place in Simlock’s queue', async () => {
  let release: () => void = () => {}
  vi.mocked(session.open).mockImplementationOnce(
    () => new Promise((done) => (release = () => done({ device_udid: 'UDID-1' }))),
  )
  vi.mocked(host.status).mockResolvedValue({
    devices: [],
    leases: [],
    waiting: [{ requesterId: 'x', spec: { platform: 'ios' }, createdAt: 1, stage: 'queued', queuePosition: 2 }],
    capacity: {},
  } as never)
  const testDevices = devices()
  const opening = testDevices.open('thread-a', { platform: 'ios' })
  await vi.waitFor(() => expect(session.open).toHaveBeenCalled())
  expect(await testDevices.waiting()).toEqual([{ taskId: 'thread-a', platform: 'ios', position: 2 }])
  expect(await testDevices.placeOf('thread-a')).toEqual({ state: 'waiting', position: 2 })
  release()
  await opening
  expect(await testDevices.waiting()).toEqual([])
  expect(await testDevices.placeOf('thread-a')).toEqual({ state: 'held', name: 'iPhone 17' })
})

it('turns Simlock’s stream frames into access units a WebRTC viewer can start from', () => {
  const sps = Buffer.from([0x67, 0x64, 0x00, 0x1f, 0xac])
  const pps = Buffer.from([0x68, 0xee, 0x3c])
  const avcc = Buffer.concat([
    Buffer.from([1, 0x64, 0x00, 0x1f, 0xff, 0xe1, 0, sps.length]),
    sps,
    Buffer.from([1, 0, pps.length]),
    pps,
  ])
  expect(parameterSets(avcc)).toEqual([sps, pps])
  const slice = Buffer.from([0x65, 1, 2, 3])
  const frame = (tag: number, payload: Buffer) => {
    const header = Buffer.alloc(5)
    header.writeUInt32BE(payload.length + 1)
    header[4] = tag
    return Buffer.concat([header, payload])
  }
  const lengthPrefixed = Buffer.concat([Buffer.from([0, 0, 0, slice.length]), slice])
  const stream = Buffer.concat([
    frame(5, Buffer.from('{"width":734,"height":1600}')),
    frame(1, avcc),
    frame(2, lengthPrefixed),
  ])
  const reader = new FrameReader()
  // Frames split across chunks still come out whole.
  const frames = [...reader.push(stream.subarray(0, 7)), ...reader.push(stream.subarray(7))]
  expect(frames.map((entry) => entry.tag)).toEqual([5, 1, 2])
  expect(avccUnits(frames[2]!.payload)).toEqual([slice])
})

it('shows a thread it is waiting only when its device does not come at once', async () => {
  vi.useFakeTimers()
  try {
    const waiting = vi.fn()
    let release: () => void = () => {}
    vi.mocked(session.open).mockImplementationOnce(
      () => new Promise((done) => (release = () => done({ device_udid: 'UDID-1' }))),
    )
    const opening = devices({ waiting }).open('thread-a', { platform: 'ios' })
    await vi.advanceTimersByTimeAsync(3100)
    expect(waiting).toHaveBeenCalledWith('thread-a', 'ios')
    release()
    await opening
    // A device that comes at once shows no waiting card.
    await devices({ waiting }).open('thread-b', { platform: 'ios' })
    await vi.advanceTimersByTimeAsync(3100)
    expect(waiting).toHaveBeenCalledTimes(1)
  } finally {
    vi.useRealTimers()
  }
})

it('turns the person’s choices into Simlock’s settings, putting Simlock’s own cap back for Automatic', () => {
  expect(chosenConfig({ keepWarm: false, maxRunning: null, slim: false })).toEqual({
    'warmPool.enabled': 'false',
    'capacity.config.limits.maxRunning': '7',
    'ios.defaultMode': 'full',
  })
  expect(chosenConfig({ keepWarm: true, maxRunning: 2, slim: true })).toEqual({
    'warmPool.enabled': 'true',
    'capacity.config.limits.maxRunning': '2',
    'ios.defaultMode': 'slim',
  })
})

it('finds a device’s own process for Resources: launchd_sim by UDID, qemu by its port', () => {
  const table = [
    '  101 /usr/sbin/notifyd',
    '  202 launchd_sim /Users/me/.ramu/simlock/devices/ios/UDID-1/data/var/run/launchd_bootstrap.plist',
    '  303 /sdk/emulator/qemu/darwin-aarch64/qemu-system-aarch64 -avd simlock_x -port 5588 -no-snapshot-save',
    '  404 /sdk/emulator/qemu/darwin-aarch64/qemu-system-aarch64 -avd other -port 5554',
  ].join('\n')
  expect(processFor(table, 'ios', 'UDID-1')).toBe(202)
  expect(processFor(table, 'android', 'emulator-5588')).toBe(303)
  expect(processFor(table, 'ios', 'UDID-2')).toBeNull()
})

it('gives back devices an earlier run of Ramu held, since Simlock keeps renewing them after Ramu stops', async () => {
  const calls: string[][] = []
  const exec = vi.fn(async (_file: string, args: string[]) => {
    const command = args.slice(1)
    calls.push(command)
    if (command[0] === 'config') return command[1] === 'get' ? 'unchanged' : ''
    if (command[0] === 'daemon') return 'Daemon running'
    if (command.join(' ') === 'token list')
      return JSON.stringify({
        tokens: [
          { id: 'tok_old', role: 'agent', label: 'ramu:mine thread-a' },
          { id: 'tok_profile', role: 'agent', label: 'ramu:other thread-a' },
          { id: 'tok_mine', role: 'agent', label: 'agent-device on this Mac' },
        ],
      })
    if (command[0] === 'token' && command[1] === 'create')
      return JSON.stringify({ secret: 'operator-secret', token: { id: 'tok_op' } })
    return ''
  })
  const http = vi.fn(
    async () =>
      new Response(
        JSON.stringify({
          leases: [
            { id: 'lease-old', ownerId: 'tok_old' },
            { id: 'lease-other', ownerId: 'tok_someone' },
            { id: 'lease-profile', ownerId: 'tok_profile' },
          ],
        }),
      ),
  )
  const real = await vi.importActual<typeof import('../src/testDevice/simlock')>('../src/testDevice/simlock')
  // The real host checks Simlock is installed, so give it an installed copy apart from this machine's own.
  const tools = mkdtempSync(join(tmpdir(), 'ramu-tools-'))
  vi.stubEnv('RAMU_TOOLS_DIR', tools)
  for (const file of ['node_modules/simlock/dist/cli/main.js', 'node_modules/.bin/agent-device']) {
    const path = join(real.simlockToolDir(), file)
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, '')
  }
  try {
    await new real.SimlockHost(() => ({}), exec, http as unknown as typeof fetch, 'ramu:mine').ready()
  } finally {
    vi.unstubAllEnvs()
    rmSync(tools, { recursive: true, force: true })
  }
  expect(calls).toContainEqual(['token', 'revoke', 'tok_old'])
  expect(calls).not.toContainEqual(['token', 'revoke', 'tok_mine'])
  expect(calls).toContainEqual(['release', 'lease-old'])
  expect(calls).not.toContainEqual(['release', 'lease-other'])
  // Another Ramu on this computer keeps its devices.
  expect(calls).not.toContainEqual(['token', 'revoke', 'tok_profile'])
  expect(calls).not.toContainEqual(['release', 'lease-profile'])
  expect(real.tokenLabel('/a')).not.toBe(real.tokenLabel('/b'))
  expect(real.tokenLabel('/a')).toBe(real.tokenLabel('/a/'))
})

it('points the Simlock node shim at the Ramu running now when the one it was installed with moved', () => {
  const tools = mkdtempSync(join(tmpdir(), 'ramu-tools-'))
  vi.stubEnv('RAMU_TOOLS_DIR', tools)
  try {
    const shim = join(simlockToolDir(), 'bin/node')
    mkdirSync(join(simlockToolDir(), 'bin'), { recursive: true })
    writeFileSync(shim, '#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec "/gone/checkout/Electron" "$@"\n')
    simlockEnvironment()
    expect(readFileSync(shim, 'utf8')).toBe(`#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec "${process.execPath}" "$@"\n`)
  } finally {
    vi.unstubAllEnvs()
    rmSync(tools, { recursive: true, force: true })
  }
})

it('keeps a held device by renewing its lease with the thread’s own token', async () => {
  const testDevices = devices()
  await testDevices.open('thread-a', { platform: 'ios' })
  await testDevices.keep()
  expect(requests.find((entry) => entry.path === '/v1/leases/lease-1/renew')).toMatchObject({
    init: { method: 'POST' },
    holder: 'secret-a',
  })
  expect(session.close).not.toHaveBeenCalled()
})

it('lets go of a device nobody used for half an hour, but not while someone watches it', async () => {
  const released = vi.fn()
  const testDevices = devices({ released })
  await testDevices.open('thread-a', { platform: 'ios' })
  const now = vi.spyOn(Date, 'now')
  try {
    const watching = vi.spyOn(testDevices.video('thread-a'), 'watched', 'get').mockReturnValue(true)
    now.mockReturnValue(Date.now() + 31 * 60_000)
    await testDevices.keep()
    expect(released).not.toHaveBeenCalled()
    watching.mockReturnValue(false)
    now.mockReturnValue(Date.now() + 31 * 60_000)
    await testDevices.keep()
    expect(released).toHaveBeenCalledWith('thread-a')
    expect(session.close).toHaveBeenCalled()
  } finally {
    now.mockRestore()
  }
})

it('tells the thread once and ends everything on a device Simlock no longer has, but not on a passing failure', async () => {
  const notify = vi.fn()
  const released = vi.fn()
  const testDevices = devices({ notify, released })
  await testDevices.open('thread-a', { platform: 'ios' })
  const renew = (status: number) =>
    vi.mocked(host.request).mockImplementation(async () => new Response('{}', { status }))
  renew(500)
  await testDevices.keep()
  expect(notify).not.toHaveBeenCalled()
  renew(404)
  await testDevices.keep()
  await testDevices.keep()
  expect(notify).toHaveBeenCalledTimes(1)
  expect(notify).toHaveBeenCalledWith('thread-a', 'lost', expect.stringContaining('From Ramu, not the person'))
  expect(released).toHaveBeenCalledTimes(1)
  expect(host.revokeToken).toHaveBeenCalledWith('tok_a')
})

it('opens the model asked for instead of one whose name begins the same', async () => {
  const testDevices = devices()
  vi.mocked(session.open).mockResolvedValueOnce({
    device_udid: 'UDID-1',
    lease: { device: { model: 'iPhone 17 Pro', osVersion: '27.0' } },
  })
  expect((await testDevices.open('thread-a', { platform: 'ios', model: 'iPhone 17 Pro' })).name).toMatch(/17 Pro/)
  expect((await testDevices.open('thread-a', { platform: 'ios', model: 'iPhone 17' })).name).toBe(
    'iPhone 17 · iOS 27.0',
  )
  expect(session.open).toHaveBeenCalledTimes(2)
  await testDevices.open('thread-a', { platform: 'ios', model: 'iPhone 17', os: '27.0' })
  expect(session.open).toHaveBeenCalledTimes(2)
})

it('takes one device when a thread opens two at once', async () => {
  const testDevices = devices()
  const both = await Promise.allSettled([
    testDevices.open('thread-a', { platform: 'ios' }),
    testDevices.open('thread-a', { platform: 'ios' }),
  ])
  expect(both.map((entry) => entry.status).sort()).toEqual(['fulfilled', 'rejected'])
  expect(session.open).toHaveBeenCalledTimes(1)
})

it('does not take a device for a thread stopped before its request was made', async () => {
  let ready: () => void = () => {}
  vi.mocked(host.ready).mockImplementation(() => new Promise<void>((done) => (ready = done)))
  const testDevices = devices()
  const opening = testDevices.open('thread-a', { platform: 'ios' })
  await testDevices.releaseThread('thread-a')
  ready()
  await expect(opening).rejects.toThrow('stopped')
  expect(session.open).not.toHaveBeenCalled()
  expect((await testDevices.status().catch(() => ({ inUse: [] }))).inUse).toEqual([])
})

it('leaves Simlock alone when the status is read with test devices off', async () => {
  const off = new TestDevices(() => false, { host, newSession: () => session, platform: 'darwin', arch: 'arm64' })
  const status = await off.status()
  expect(status.enabled).toBe(false)
  expect(status.models).toEqual({ ios: [], android: [] })
  for (const call of [host.ready, host.catalog, host.status, host.request, host.createToken])
    expect(call).not.toHaveBeenCalled()
})

it('lets go of a device whose token was revoked', async () => {
  const released = vi.fn()
  const testDevices = devices({ released })
  await testDevices.open('thread-a', { platform: 'ios' })
  vi.mocked(host.request).mockImplementation(async () => new Response('{}', { status: 401 }))
  await testDevices.keep()
  expect(released).toHaveBeenCalledWith('thread-a')
})

it('measures the screen by the app, never by a system alert over it', () => {
  const element = (kind: string, width: number, depth = 0) => ({
    ref: 'e1',
    kind,
    label: null,
    value: null,
    identifier: null,
    rect: { x: 0, y: 0, width, height: 100 },
    hittable: true,
    editable: false,
    depth,
  })
  expect(screenElement([element('application', 402)])?.rect.width).toBe(402)
  expect(screenElement([element('alert', 320), element('button', 100, 1)])).toBeUndefined()
})

/** A real host over a pretend Simlock, with an installed copy apart from this machine's own. */
async function withRealHost(
  config: Record<string, string>,
  run: (made: InstanceType<typeof SimlockHost>, calls: string[][], http: ReturnType<typeof vi.fn>) => Promise<void>,
) {
  const real = await vi.importActual<typeof import('../src/testDevice/simlock')>('../src/testDevice/simlock')
  const calls: string[][] = []
  let made = 0
  const exec = vi.fn(async (_file: string, args: string[]) => {
    const command = args[0]?.endsWith('main.js') ? args.slice(1) : args
    calls.push(command)
    if (command[0] === 'config' && command[1] === 'get') return `${config[command[2]!] ?? ''}\n`
    if (command[0] === 'daemon' && command[1] === 'status') return 'running'
    if (command[0] === 'token' && command[1] === 'list')
      return JSON.stringify({ tokens: [{ id: 'tok_held', role: 'agent', label: 'ramu:mine thread-a' }] })
    if (command[0] === 'token' && command[1] === 'create')
      return JSON.stringify({ secret: `secret-${++made}`, token: { id: `tok_${made}` } })
    return ''
  })
  const http = vi.fn(async () => new Response(JSON.stringify({ leases: [] })))
  const tools = mkdtempSync(join(tmpdir(), 'ramu-tools-'))
  vi.stubEnv('RAMU_TOOLS_DIR', tools)
  for (const file of ['node_modules/simlock/dist/cli/main.js', 'node_modules/.bin/agent-device']) {
    const path = join(real.simlockToolDir(), file)
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, '')
  }
  config['capabilities.agent-device.command'] = JSON.stringify(real.agentDeviceExecutable())
  try {
    await run(new real.SimlockHost(() => ({}), exec, http as unknown as typeof fetch, 'ramu:mine'), calls, http)
  } finally {
    vi.unstubAllEnvs()
    rmSync(tools, { recursive: true, force: true })
  }
}
const printed = () =>
  Object.fromEntries(
    Object.entries(SIMLOCK_CONFIG).map(([key, value]) => [
      key,
      /^(true|false|\d+)$/.test(value) ? value : `"${value}"`,
    ]),
  )

it('does not restart a daemon that already has Ramu’s settings', async () => {
  expect([configValue('"127.0.0.1"\n'), configValue('4795'), configValue('true'), configValue('')]).toEqual([
    '127.0.0.1',
    '4795',
    'true',
    '',
  ])
  await withRealHost(printed(), async (made, calls) => {
    await made.ready()
    expect(calls.filter((call) => call[0] === 'config' && call[1] === 'set')).toEqual([])
    expect(calls).not.toContainEqual(['daemon', 'stop'])
  })
})

it('keeps threads’ devices when a changed choice is applied', async () => {
  await withRealHost(printed(), async (made, calls) => {
    await made.ready()
    calls.length = 0
    await made.reconfigure()
    expect(calls.filter((call) => call[0] === 'token' || call[0] === 'release')).toEqual([])
  })
})

it('makes one new operator token when its own was revoked, and leaves a thread’s refusal alone', async () => {
  await withRealHost(printed(), async (made, calls, http) => {
    await made.ready()
    calls.length = 0
    http.mockImplementation(async (_url: string, init: RequestInit) =>
      Response.json(
        {},
        { status: (init.headers as Record<string, string>).authorization === 'Bearer secret-2' ? 200 : 401 },
      ),
    )
    const answers = await Promise.all([made.request('/v1/leases'), made.request('/v1/leases')])
    expect(answers.map((answer) => answer.status)).toEqual([200, 200])
    expect(calls.filter((call) => call[0] === 'token' && call[1] === 'create')).toHaveLength(1)
    expect((await made.request('/v1/leases/x/renew', {}, 'revoked')).status).toBe(401)
    expect(calls.filter((call) => call[0] === 'token' && call[1] === 'create')).toHaveLength(1)
  })
})

it('never lists the elements of a screen that changed before its picture', async () => {
  const named = (label: string) => [{ ref: 'e1', type: 'Button', label, rect: { x: 0, y: 0, width: 400, height: 800 } }]
  const look = async (pictures: string[], lists: string[], forViewer = false) => {
    const bytes = vi.fn(async () => Buffer.from(pictures.length > 1 ? pictures.shift()! : pictures[0]!))
    const read = vi.fn(async () => named(lists.length > 1 ? lists.shift()! : lists[0]!))
    vi.mocked(session.open).mockResolvedValueOnce({ serial: 'emulator-5554' } as never)
    vi.mocked(session.snapshot).mockImplementation(read as never)
    const testDevices = devices({ bytes })
    await testDevices.open('thread-a', { platform: 'android' })
    await vi.waitFor(() => expect(read).toHaveBeenCalled())
    read.mockClear()
    const backend = testDevices.backend('thread-a')
    const seen = await backend.capture(testDevices.target('thread-a'), forViewer ? { forViewer: true } : undefined)
    await testDevices.releaseThread('thread-a')
    return {
      picture: Buffer.from(seen.data, 'base64').toString(),
      text: seen.text ?? '',
      reads: read.mock.calls.length,
    }
  }
  // At rest, one look is enough. (The first list is the one read while the device opens.)
  expect(await look(['home'], ['opening', 'Home'])).toMatchObject({ picture: 'home', reads: 1 })
  // A sheet opened while the elements were read: they are read again, for the picture that came after.
  const changed = await look(['home', 'sheet', 'sheet'], ['opening', 'Home', 'Pair a host'])
  expect(changed).toMatchObject({ picture: 'sheet', reads: 2 })
  expect(changed.text).toContain('Pair a host')
  expect(changed.text).not.toContain('Home')
  // A screen that never rests is looked at a limited number of times, and people watching never wait for elements.
  expect((await look(['1', '2', '3', '4'], ['opening', 'Playing'])).reads).toBe(2)
  expect((await look(['home'], ['opening', 'Home'], true)).reads).toBe(0)
})
