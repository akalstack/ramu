import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'
import {
  processFor,
  screenElement,
  startingPointName,
  startingPointOf,
  testDeviceList,
  TestDevices,
} from '../src/testDevice/testDevices'
import { parseSnapshot, type AgentDeviceSession } from '../src/testDevice/agentDevice'
import {
  chosenConfig,
  configValue,
  parseDoctor,
  SIMLOCK_CONFIG,
  simlockEnvironment,
  simlockToolDir,
  type SimlockHost,
} from '../src/testDevice/simlock'
import { DeviceInput } from '../src/testDevice/deviceInput'
import { avccUnits, FrameReader, parameterSets } from '../src/testDevice/deviceVideo'
import { ComputerService } from '../src/computer/service'
import { ComputerNotRun } from '@ramu/shared/computerBridge'
import { HUMAN_IDLE_MS } from '../src/computer/session'
import { deviceSource } from '../src/recording/tools'

vi.mock('../src/testDevice/simlock', async (original) => ({
  ...(await original<typeof import('../src/testDevice/simlock')>()),
  simlockInstalled: () => true,
}))

/** What agent-device answers for these elements, read as Ramu reads it. */
const elements = (nodes: object[]) => parseSnapshot(JSON.stringify({ data: { nodes } }))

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
    label: 'ramu:0123456789ab',
    baselines: vi.fn(async () => []),
    saveBaseline: vi.fn(async () => {}),
    removeBaseline: vi.fn(async () => {}),
    install: vi.fn(async () => {}),
    ready: vi.fn(async () => {}),
    leaveMissingCopy: vi.fn(async () => {}),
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
    press: vi.fn(async () => ({})),
    longpress: vi.fn(async () => ({})),
    fill: vi.fn(async () => ({})),
    type: vi.fn(async () => ({})),
    swipe: vi.fn(async () => ({})),
    back: vi.fn(async () => ({})),
    home: vi.fn(async () => ({})),
    appSwitcher: vi.fn(async () => ({})),
    dismissKeyboard: vi.fn(async () => ({})),
    close: vi.fn(async () => {}),
    command: vi.fn(async () => ({})),
  } as unknown as AgentDeviceSession
})

const devices = (patch: Partial<ConstructorParameters<typeof TestDevices>[1]> = {}) =>
  new TestDevices(() => true, { host, newSession: () => session, platform: 'darwin', arch: 'arm64', ...patch })

it('lists both platforms for test_device_list, or one, with models narrowed by name', async () => {
  const status = await devices().status()
  const all = testDeviceList(status, 'thread-a')
  expect(Object.keys(all)).toEqual(['ios', 'android', 'defaults', 'held'])
  expect(all.ios!.models).toEqual(status.models.ios)
  expect(all.defaults).toEqual(status.defaults)
  const ios = testDeviceList(status, 'thread-a', { platform: 'ios', query: 'pro' })
  expect(ios).not.toHaveProperty('android')
  expect(ios.ios!.models.map((model) => model.name)).toEqual(['iPhone 18 Pro'])
  expect(ios.defaults).toEqual({ ios: 'iPhone 17' })
  expect(testDeviceList(status, 'thread-a', { platform: 'android' })).not.toHaveProperty('ios')
})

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

it('keeps the device, its video, recording and Stop when the app closes with the person in control', async () => {
  const frame = (tag: number, payload: Buffer) => {
    const header = Buffer.alloc(5)
    header.writeUInt32BE(payload.length + 1)
    header[4] = tag
    return Buffer.concat([header, payload])
  }
  let stream!: ReadableStreamDefaultController<Uint8Array>
  const answer = vi.mocked(host.request).getMockImplementation()!
  vi.mocked(host.request).mockImplementation(async (path, init, holder) =>
    path.endsWith('/stream')
      ? new Response(new ReadableStream<Uint8Array>({ start: (controller) => void (stream = controller) }))
      : answer(path, init, holder),
  )
  let now = 0
  let appOpen = true
  const screens = new ComputerService(devices().backend('none'), () => now)
  screens.localViewer = () => appOpen
  const testDevices = devices({ released: (taskId) => screens.end(taskId) })
  await testDevices.open('thread-a', { platform: 'ios' })
  const screen = screens.grant(
    'thread-a',
    { target: testDevices.target('thread-a'), observe: true, input: true },
    { id: 'test-device:thread-a', name: 'iPhone', backend: testDevices.backend('thread-a') },
  )
  const window = testDevices.video('thread-a').subscribe(() => {})
  await vi.waitFor(() => expect(stream).toBeDefined())
  stream.enqueue(frame(5, Buffer.from('{"width":734,"height":1600}')))
  screen.takeControl('local')

  appOpen = false
  ;(await window).unsubscribe()
  now += HUMAN_IDLE_MS
  screen.open('run')
  const recorded: boolean[] = []
  const lost = vi.fn()
  const source = deviceSource(screens, () => testDevices.video('thread-a'), 'thread-a', 'run', lost)
  if (source.kind !== 'device') throw new Error('A device was expected.')
  const recording = await source.open((unit) => void recorded.push(unit.key))
  stream.enqueue(frame(2, Buffer.from([0, 0, 0, 1, 0x65])))
  await vi.waitFor(() => expect(recorded).toEqual([true]))
  expect(lost).not.toHaveBeenCalled()
  recording.stop()
  await testDevices.keep()
  expect(requests.find((entry) => entry.path === '/v1/leases/lease-1/renew')?.holder).toBe('secret-a')

  await testDevices.releaseThread('thread-a')
  expect(session.close).toHaveBeenCalled()
  expect(host.revokeToken).toHaveBeenCalledWith('tok_a')
  expect(screens.session('thread-a')).toBeUndefined()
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

it('says why no device can open before anyone is asked to allow one', () => {
  const off = new TestDevices(() => false, { host, newSession: () => session, platform: 'darwin', arch: 'arm64' })
  expect(off.refusal('ios')).toContain('Settings → Test devices')
  expect(devices({ platform: 'linux' }).refusal('ios')).toContain('only on a Mac')
  expect(devices().refusal('ios')).toBeNull()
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
  const element = (kind: string, width: number, depth = 0) =>
    elements([{ ref: 'e1', kind, rect: { x: 0, y: 0, width, height: 100 }, depth }])[0]!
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
  const named = (label: string) =>
    elements([{ ref: 'e1', type: 'Button', label, rect: { x: 0, y: 0, width: 400, height: 800 } }])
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
      text: (seen.outline ?? []).map((node) => node.name).join(),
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

const PROJECT = '11111111-1111-4111-8111-111111111111'
const saved = (patch: object = {}) => ({
  name: startingPointName('ramu:0123456789ab', PROJECT, 'ios'),
  version: 1,
  platform: 'ios' as const,
  model: 'iPhone 18 Pro',
  osVersion: '27.0',
  savedAt: '2026-12-01T15:45:16.478Z',
  ...patch,
})

it('names a starting point for one project and profile, within what Simlock allows', () => {
  for (const platform of ['ios', 'android'] as const) {
    const name = startingPointName('ramu:0123456789ab', PROJECT, platform)
    expect(name).toMatch(/^[a-z0-9][a-z0-9._-]{0,63}$/)
    expect(startingPointOf('ramu:0123456789ab', name)).toEqual({ platform, project: PROJECT })
    // Another profile's, and one the person saved with Simlock themselves, are not this Ramu's.
    expect(startingPointOf('ramu:ffffffffffff', name)).toBeNull()
  }
  expect(startingPointOf('ramu:0123456789ab', 'checkout')).toBeNull()
  // Any other id still gives a name Simlock takes, that reads back and can be removed again.
  const odd = startingPointName('ramu:0123456789ab', `Odd/${'x'.repeat(90)}`, 'android')
  expect(odd).toMatch(/^[a-z0-9][a-z0-9._-]{0,63}$/)
  const { project } = startingPointOf('ramu:0123456789ab', odd)!
  expect(startingPointName('ramu:0123456789ab', project, 'android')).toBe(odd)
})

it('opens a copy of the project’s starting point, and only that project’s', async () => {
  vi.mocked(host.baselines).mockResolvedValue([saved()])
  const testDevices = devices({ projectOf: (taskId) => ({ a: PROJECT, b: 'another-project' })[taskId] ?? null })
  expect(await testDevices.open('a', { platform: 'ios' })).toMatchObject({ startingPoint: 'used' })
  expect(session.open).toHaveBeenLastCalledWith({ platform: 'ios', baseline: saved().name })
  for (const taskId of ['b', 'no-project']) {
    expect(await testDevices.open(taskId, { platform: 'ios' })).not.toHaveProperty('startingPoint')
    expect(session.open).toHaveBeenLastCalledWith({ platform: 'ios', model: 'iPhone 17' })
  }
})

it('opens a new device when asked for one, or for a model or system the starting point is not on', async () => {
  vi.mocked(host.baselines).mockResolvedValue([saved()])
  const opened = async (request: object) => {
    const testDevices = devices({ projectOf: () => PROJECT })
    await testDevices.open('a', { platform: 'ios', ...request })
    return vi.mocked(session.open).mock.calls.at(-1)![0]
  }
  expect(await opened({ fresh: true })).toEqual({ platform: 'ios', model: 'iPhone 17' })
  expect(await opened({ model: 'iPhone 17' })).toEqual({ platform: 'ios', model: 'iPhone 17' })
  expect(await opened({ os: '26.0' })).toEqual({ platform: 'ios', model: 'iPhone 17', os: '26.0' })
  expect(await opened({ model: 'iPhone 18 Pro', os: '27.0' })).toEqual({ platform: 'ios', baseline: saved().name })

  // A copy the thread already holds is not a new device.
  const testDevices = devices({ projectOf: () => PROJECT })
  await testDevices.open('a', { platform: 'ios' })
  vi.mocked(session.close).mockClear()
  await testDevices.open('a', { platform: 'ios', fresh: true })
  expect(session.close).toHaveBeenCalledTimes(1)
  expect(session.open).toHaveBeenLastCalledWith({ platform: 'ios', model: 'iPhone 17' })
})

it('opens a new device and says why when the starting point cannot be used', async () => {
  vi.mocked(host.baselines).mockResolvedValue([saved({ staleReason: 'iOS 27.0 was removed' })])
  const testDevices = devices({
    projectOf: () => PROJECT,
    projectName: (id) => (id === PROJECT ? 'Shop' : null),
  })
  expect((await testDevices.open('a', { platform: 'ios' })).startingPoint).toContain('iOS 27.0 was removed')
  expect(session.open).toHaveBeenLastCalledWith({ platform: 'ios', model: 'iPhone 17' })
  expect((await testDevices.status()).startingPoints).toEqual([
    {
      projectId: PROJECT,
      projectName: 'Shop',
      platform: 'ios',
      name: 'iPhone 18 Pro · iOS 27.0',
      savedAt: Date.parse('2026-12-01T15:45:16.478Z'),
      stale: 'iOS 27.0 was removed',
    },
  ])
  vi.mocked(host.baselines).mockRejectedValue(new Error('restarting'))
  expect((await testDevices.open('b', { platform: 'ios' })).startingPoint).toContain('did not list')
  await testDevices.removeStartingPoint(PROJECT, 'ios')
  expect(host.removeBaseline).toHaveBeenCalledWith(saved().name)
})

it('saves the device and gives it back, telling the thread once, and opens no other meanwhile', async () => {
  const notify = vi.fn()
  const released = vi.fn()
  let finish: () => void = () => {}
  vi.mocked(host.saveBaseline).mockImplementationOnce(() => new Promise((done) => (finish = () => done())))
  const testDevices = devices({ projectOf: () => PROJECT, notify, released })
  await testDevices.open('a', { platform: 'ios' })
  const saving = testDevices.saveStartingPoint('a')
  expect(host.saveBaseline).toHaveBeenCalledWith('lease-1', saved().name, 'iPhone 17 · iOS 27.0')
  // Its viewer and controls end first, and Simlock ending the lease is not a lost device.
  expect(released).toHaveBeenCalledWith('a')
  await testDevices.keep()
  await expect(testDevices.open('a', { platform: 'ios' })).rejects.toThrow('being saved')
  expect(session.close).not.toHaveBeenCalled()
  finish()
  await saving
  expect(host.revokeToken).toHaveBeenCalledWith('tok_a')
  expect(notify.mock.calls.map(([, , text]) => text)).toEqual([expect.stringContaining('saved the test device')])
  await testDevices.open('a', { platform: 'ios' })
})

it('gives the device back and never says it was saved when saving fails', async () => {
  const notify = vi.fn()
  vi.mocked(host.saveBaseline).mockRejectedValueOnce(new Error('No space left'))
  const testDevices = devices({ projectOf: () => PROJECT, notify })
  await testDevices.open('a', { platform: 'ios' })
  await expect(testDevices.saveStartingPoint('a')).rejects.toThrow('No space left')
  expect(session.close).toHaveBeenCalled()
  expect(notify.mock.calls.map(([, , text]) => text)).toEqual([expect.stringContaining('failed')])
  expect((await testDevices.status()).inUse).toEqual([])
})

it('keeps a device whose thread is in no project, since it has nowhere to be saved', async () => {
  const testDevices = devices({ projectOf: () => null })
  await testDevices.open('a', { platform: 'ios' })
  await expect(testDevices.saveStartingPoint('a')).rejects.toThrow('belongs to a repository')
  expect(host.saveBaseline).not.toHaveBeenCalled()
  const { inUse } = await testDevices.status()
  expect(inUse).toHaveLength(1)
  expect(inUse[0]).not.toHaveProperty('canSave')
})

it('moves an earlier Simlock on only while nobody uses a device, installing before it stops', async () => {
  const real = await vi.importActual<typeof import('../src/testDevice/simlock')>('../src/testDevice/simlock')
  const tools = mkdtempSync(join(tmpdir(), 'ramu-tools-'))
  vi.stubEnv('RAMU_TOOLS_DIR', tools)
  const place = (dir: string) => {
    for (const file of ['node_modules/simlock/dist/cli/main.js', 'node_modules/.bin/agent-device']) {
      mkdirSync(join(dir, file, '..'), { recursive: true })
      writeFileSync(join(dir, file), '')
    }
  }
  place(join(tools, 'simlock-0.5.0'))
  place(join(tools, 'simlock-0.10.0'))
  let leases: object[][] = []
  let offline = false
  const steps: string[] = []
  const exec = vi.fn(async (file: string, args: string[]) => {
    if (args[0] === 'install') {
      steps.push('install')
      if (offline) throw new Error('offline')
      place(real.simlockToolDir())
      return ''
    }
    if (args[1] === '--version') return real.TESTED_PAIR.simlock
    // Asked with the newest earlier release's own command.
    expect(file).toBe(join(tools, 'simlock-0.10.0/bin/node'))
    steps.push(args.slice(1, 3).join(' '))
    return args[1] === 'status' ? JSON.stringify({ leases: leases.shift() ?? [], waiting: [] }) : ''
  })
  // npm is found on this machine, so nothing is installed for real: `exec` stands in for it.
  const install = () => new real.SimlockHost(() => ({}), exec, fetch, 'ramu:mine').install()
  try {
    leases = [[{ id: 'someone' }]]
    await expect(install()).rejects.toThrow('is using a test device')
    expect(steps.splice(0)).toEqual(['status --json'])

    // Opened while it was installing: the earlier one keeps running, and this can be done again.
    leases = [[], [{ id: 'someone' }]]
    await expect(install()).rejects.toThrow('is using a test device')
    expect(steps.splice(0)).toEqual(['status --json', 'install', 'status --json'])
    expect(real.simlockInstalled()).toBe(false)

    offline = true
    await expect(install()).rejects.toThrow('offline')
    expect(steps.splice(0)).toEqual(['status --json', 'install'])

    offline = false
    await install()
    expect(steps.splice(0)).toEqual(['status --json', 'install', 'status --json', 'daemon stop'])
    expect(real.simlockInstalled()).toBe(true)
  } finally {
    vi.unstubAllEnvs()
    rmSync(tools, { recursive: true, force: true })
  }
})

it('clamps test_device_scroll swipe endpoints inside screen bounds and wires longpress, fill, and keys', async () => {
  const commands: string[][] = []
  const run = vi.fn(async (args: string[]) => {
    commands.push(args)
    return 'ok'
  })
  const png = Buffer.alloc(24)
  png.set([0x89, 0x50, 0x4e, 0x47])
  png.writeUInt32BE(1206, 16)
  png.writeUInt32BE(2622, 20)
  vi.mocked(session.snapshot).mockResolvedValue(
    elements([
      { ref: 'e1', kind: 'application', label: 'App', rect: { x: 0, y: 0, width: 402, height: 874 } },
      { ref: 'e3', kind: 'text-field', label: 'Name', rect: { x: 0, y: 0, width: 402, height: 40 }, depth: 1 },
      { ref: 'e4', kind: 'scroll-area', label: 'Days', rect: { x: 0, y: 100, width: 400, height: 100 }, depth: 1 },
    ]),
  )
  const testDevices = devices({ run, bytes: async () => png })
  vi.mocked(session.open).mockResolvedValueOnce({
    serial: 'emulator-5554',
    lease: { device: { model: 'Pixel 9', osVersion: '15' } },
  })
  await testDevices.open('thread-a', { platform: 'android' })
  const backend = testDevices.backend('thread-a')
  const target = testDevices.target('thread-a')
  await backend.capture(target)

  // Large scroll delta would overshoot y < 0; destination stays strictly inside safe margins (8% of 874 = 70).
  await backend.perform(target, { kind: 'scroll', x: 603, y: 1311, dx: 0, dy: 5000 })
  expect(session.swipe).toHaveBeenLastCalledWith({ x: 201, y: 437 }, { x: 201, y: 70 })

  await backend.perform(target, { kind: 'click', ref: '@e1', longPressMs: 750 })
  expect(session.longpress).toHaveBeenCalledWith({ ref: 'e1' }, 750)

  // A part scrolls inside itself, whatever the distance.
  await backend.perform(target, { kind: 'scroll', ref: '4', dx: 3000, dy: 0 })
  expect(session.swipe).toHaveBeenLastCalledWith({ x: 360, y: 150 }, { x: 40, y: 150 })
  await expect(backend.perform(target, { kind: 'click', ref: '9' })).rejects.toBeInstanceOf(ComputerNotRun)

  await backend.perform(target, { kind: 'type', ref: '3', text: '', clear: true })
  expect(session.fill).toHaveBeenCalledWith('e3', '')

  await backend.perform(target, { kind: 'key', key: 'DismissKeyboard' })
  expect(session.dismissKeyboard).toHaveBeenCalled()
  await backend.perform(target, { kind: 'key', key: 'AppSwitcher' })
  expect(session.appSwitcher).toHaveBeenCalled()
  await backend.perform(target, { kind: 'key', key: 'Backspace' })
  await backend.perform(target, { kind: 'key', key: 'Delete' })
  await backend.perform(target, { kind: 'key', key: 'Tab' })
  expect(commands).toContainEqual(['adb', '-s', 'emulator-5554', 'shell', 'input', 'keyevent', '67'])
  expect(commands).toContainEqual(['adb', '-s', 'emulator-5554', 'shell', 'input', 'keyevent', '112'])
  expect(commands).toContainEqual(['adb', '-s', 'emulator-5554', 'shell', 'input', 'keyevent', '61'])
  await backend.perform(target, { kind: 'key', key: 'ArrowLeft' })
  expect(commands).toContainEqual(['adb', '-s', 'emulator-5554', 'shell', 'input', 'keyevent', '21'])
  await backend.perform(target, { kind: 'key', key: 'a', modifiers: ['Control'] })
  expect(commands).toContainEqual(['adb', '-s', 'emulator-5554', 'shell', 'input', 'keycombination', '113', '29'])
  await expect(backend.perform(target, { kind: 'key', key: 'F13' })).rejects.toThrow(/arrow keys/)
})

it('rotates Android emulators via accelerometer (including landscape-native tablets) and non-emulators via user-rotation', async () => {
  const calls: string[][] = []
  let wmSize = 'Physical size: 1080x2400\n'
  const run = vi.fn(async (args: string[]) => {
    calls.push(args)
    return args.includes('wm') ? wmSize : 'ok'
  })
  const testDevices = devices({ run })
  vi.mocked(session.open).mockResolvedValueOnce({
    serial: 'emulator-5554',
    lease: { device: { model: 'Pixel 9', osVersion: '15' } },
  })
  await testDevices.open('thread-a', { platform: 'android' })
  await testDevices.rotate('thread-a', 'landscape-left')
  expect(calls).toEqual([
    ['adb', '-s', 'emulator-5554', 'shell', 'wm', 'size'],
    ['adb', '-s', 'emulator-5554', 'shell', 'settings', 'put', 'system', 'accelerometer_rotation', '1'],
    ['adb', '-s', 'emulator-5554', 'shell', 'cmd', 'window', 'user-rotation', 'free'],
    ['adb', '-s', 'emulator-5554', 'emu', 'sensor', 'set', 'acceleration', '9.81:0:0'],
  ])

  calls.length = 0
  wmSize = 'Physical size: 2560x1600\n'
  await testDevices.rotate('thread-a', 'landscape-left')
  expect(calls.at(-1)).toEqual(['adb', '-s', 'emulator-5554', 'emu', 'sensor', 'set', 'acceleration', '0:9.81:0'])

  vi.mocked(session.open).mockResolvedValueOnce({
    serial: 'device-usb-1',
    lease: { device: { model: 'Pixel', osVersion: '15' } },
  })
  await testDevices.open('thread-b', { platform: 'android' })
  calls.length = 0
  wmSize = 'Physical size: 1080x2400\n'
  await testDevices.rotate('thread-b', 'landscape-right')
  expect(calls).toEqual([
    ['adb', '-s', 'device-usb-1', 'shell', 'wm', 'size'],
    ['adb', '-s', 'device-usb-1', 'shell', 'cmd', 'window', 'user-rotation', 'lock', '3'],
  ])
})

it('places a person’s touch by the picture they touched, also after the device turned', async () => {
  const tap = vi.spyOn(DeviceInput.prototype, 'tap').mockResolvedValue()
  try {
    const testDevices = devices()
    await testDevices.open('thread-a', { platform: 'ios' })
    const backend = testDevices.backend('thread-a')
    // Measured upright, before it turned.
    vi.mocked(session.snapshot).mockResolvedValue(
      elements([{ ref: 'e1', kind: 'application', label: 'App', rect: { x: 0, y: 0, width: 400, height: 800 } }]),
    )
    await testDevices.rotate('thread-a', 'portrait')
    const touch = (picture?: { width: number; height: number }) =>
      backend.perform(
        testDevices.target('thread-a'),
        { kind: 'click', x: 800, y: 100, ...(picture ? { picture } : {}) },
        { byPerson: true },
      )
    await vi.waitFor(async () => {
      await touch({ width: 1000, height: 500 })
      expect(tap).toHaveBeenCalled()
    })
    expect(tap.mock.calls[0]![0]).toEqual({ x: 0.8, y: 0.2 })
  } finally {
    tap.mockRestore()
  }
})
