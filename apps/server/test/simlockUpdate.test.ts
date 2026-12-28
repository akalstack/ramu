import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  activeSimlock,
  chooseSimlock,
  SimlockHost,
  simlockChoice,
  simlockReleases,
  type Exec,
  type SimlockPair,
} from '../src/testDevice/simlock'
import {
  checkInstalled,
  declaredAgentDevice,
  goBackToPair,
  IncompatiblePair,
  moveToPair,
  releaseWaitMs,
  SimlockUpdates,
  supportedSimlock,
} from '../src/testDevice/simlockUpdate'

const OLD: SimlockPair = { simlock: '0.9.0', agentDevice: '0.21.41' }
const NEW: SimlockPair = { simlock: '0.13.0', agentDevice: '0.23.1' }

let root: string
let home: string
/** What differs in the new release, so each test breaks one thing. */
let broken: {
  setting?: string
  help?: string
  protocol?: number
  start?: boolean
  lostStartingPoint?: boolean
  route?: string
}
let leases: object[]
let running: string | null
let steps: string[]

const place = (pair: SimlockPair) => {
  const dir = join(root, 'tools', `simlock-${pair.simlock}`)
  for (const [file, text] of [
    ['node_modules/simlock/dist/cli/main.js', ''],
    ['node_modules/.bin/agent-device', ''],
    ['node_modules/simlock/package.json', JSON.stringify({ version: pair.simlock })],
    ['node_modules/agent-device/package.json', JSON.stringify({ version: pair.agentDevice })],
  ] as const) {
    mkdirSync(join(dir, file, '..'), { recursive: true })
    writeFileSync(join(dir, file), text)
  }
}

const settingsFile = (env: NodeJS.ProcessEnv) => join(env.SIMLOCK_HOME!, 'config.json')
const settings = (env: NodeJS.ProcessEnv): Record<string, string> =>
  existsSync(settingsFile(env)) ? (JSON.parse(readFileSync(settingsFile(env), 'utf8')) as Record<string, string>) : {}
/** The data's own version: a newer Simlock raises it, and an older one then refuses it. */
const data = () => (existsSync(join(home, 'state.db')) ? readFileSync(join(home, 'state.db'), 'utf8') : '')

/** Simlock and agent-device as the real ones answered when both pairs were run. */
const exec: Exec = async (file, args, env = {}) => {
  const version = /simlock-(\d+\.\d+\.\d+)/.exec(file)![1]!
  const pair = version === NEW.simlock ? NEW : OLD
  const isNew = pair === NEW
  if (file.endsWith('agent-device')) {
    if (args[0] === '--version') return pair.agentDevice
    if (args[0] === 'help')
      return isNew && broken.help === args[1]
        ? 'Error (INVALID_ARGS): Unknown command.'
        : `Usage: ${args[1]} --daemon-base-url --force --platform --device --os --device-baseline --relaunch --timeout -i @ref durationMs <text> <x1> dismiss enter`
    return JSON.stringify({ success: true, data: { devices: [] } })
  }
  const [command, sub, ...rest] = args.slice(1)
  const own = env.SIMLOCK_HOME === home
  if (sub === '--help')
    return isNew && broken.help === command
      ? ''
      : 'Usage: --json start stop status create --role agent operator --label list revoke save --lease --note remove --yes <lease-id>'
  if (command === 'config' && sub === 'set') {
    if (isNew && broken.setting === rest[0]) throw new Error(`Unknown config key: "${rest[0]}"`)
    writeFileSync(settingsFile(env), JSON.stringify({ ...settings(env), [rest[0]!]: rest[1]! }))
    return ''
  }
  if (!own) throw new Error('another Simlock worker runs for this user')
  if (command === 'config') return settings(env)[rest[0]!] ?? ''
  if (command === 'daemon' && sub === 'stop') {
    steps.push(`stop ${running}`)
    running = null
    return 'Daemon stopping'
  }
  if (command === 'daemon' && sub === 'status') return running ? 'Daemon: running (worker)' : 'Daemon stopped'
  if (command === 'daemon' && sub === 'start') {
    if (isNew && broken.start) throw new Error('The daemon could not start.')
    if (!isNew && data().includes('new')) throw new Error('registry is at version 13; this Simlock knows up to 10.')
    running = version
    steps.push(`start ${version}`)
    if (isNew) writeFileSync(join(home, 'state.db'), `${data()} new`)
    return 'Daemon running'
  }
  if (command === 'status')
    return JSON.stringify({
      devices: [],
      leases,
      waiting: [],
      capacity: {},
      capabilities: ['agent-device', 'input', 'stream'].map((name) => ({ name, state: 'available' })),
      daemon: { version: running },
    })
  if (command === 'token' && sub === 'create') return JSON.stringify({ secret: 's', token: { id: 't' } })
  if (command === 'token') return JSON.stringify({ tokens: [] })
  if (command === 'baseline')
    return JSON.stringify({ baselines: isNew && broken.lostStartingPoint ? [] : [{ name: 'ramu-x-ios-p' }] })
  if (command === 'catalog') return JSON.stringify({ platforms: [] })
  return ''
}

const http = vi.fn(async (url: string) => {
  const path = new URL(url).pathname
  if (path.endsWith('/health')) {
    const of = running === NEW.simlock ? NEW : OLD
    return Response.json({
      rpcProtocolVersion: 3,
      upstream: { version: of.agentDevice, rpcProtocolVersion: of === NEW ? (broken.protocol ?? 3) : 3 },
    })
  }
  if (path === '/v1/leases') return Response.json({ leases: [] })
  if (path.includes('/leases/'))
    return running === NEW.simlock && broken.route && path.endsWith(broken.route)
      ? new Response('404 Not Found', { status: 404 })
      : Response.json({ error: { code: 'UNKNOWN_LEASE' } }, { status: 404 })
  return new Response(': open\n\n')
})

const host = () => new SimlockHost(() => ({}), exec, http as unknown as typeof fetch, 'ramu:test')
const idle = () => false

it('restarts a daemon whose copy of Ramu is gone before a device is opened, but never under a held one', async () => {
  const daemon = join(root, 'tools', `simlock-${OLD.simlock}`, 'node_modules/simlock/dist/daemon/main.js')
  // The path of a service's own copy has a space in it.
  const copy = join(root, 'Application Support', 'Ramu.app/Contents/MacOS/Ramu')
  let runsOn = copy
  const made = new SimlockHost(
    () => ({}),
    exec,
    http as unknown as typeof fetch,
    'ramu:test',
    async () => `    1 /sbin/launchd\n  412 ${runsOn} ${daemon}\n`,
  )
  await made.ready()
  mkdirSync(join(copy, '..'), { recursive: true })
  writeFileSync(copy, '')
  steps = []
  await made.leaveMissingCopy()
  expect(steps).toEqual([])

  // An update moved the service to a new copy, and the old one was cleaned up under the daemon.
  rmSync(copy)
  leases = [{ id: 'lease-of-another-thread' }]
  await made.leaveMissingCopy()
  expect(steps).toEqual([])

  leases = []
  await Promise.all([made.leaveMissingCopy(), made.leaveMissingCopy()])
  expect(steps).toEqual([`stop ${OLD.simlock}`, `start ${OLD.simlock}`])
  runsOn = process.execPath
  await made.leaveMissingCopy()
  expect(steps).toHaveLength(2)
})

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ramu-pair-'))
  home = join(root, 'simlock')
  mkdirSync(join(root, 'tools'))
  mkdirSync(home)
  vi.stubEnv('RAMU_TOOLS_DIR', join(root, 'tools'))
  vi.stubEnv('RAMU_SIMLOCK_HOME', home)
  vi.stubEnv('HOME', root)
  writeFileSync(join(home, 'state.db'), 'old')
  place(OLD)
  place(NEW)
  chooseSimlock({ active: OLD.simlock })
  broken = {}
  leases = []
  running = null
  steps = []
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

/** The working pair still runs on its own data. */
const unchanged = () => {
  expect(activeSimlock()).toBe(OLD.simlock)
  expect(running).toBe(OLD.simlock)
  expect(data()).toBe('old')
}

it('takes the agent-device a Simlock release was built with, and says when it names none', () => {
  expect(
    declaredAgentDevice({ version: '0.12.0', dependencies: { '@agent-device/proxy': '0.22.4', hono: '^4.0.0' } }),
  ).toBe('0.22.4')
  expect(declaredAgentDevice({ version: '0.13.0', dependencies: { '@agent-device/proxy': '^0.22.4' } })).toBeNull()
  expect(declaredAgentDevice({ version: '0.2.0' })).toBeNull()
})

it('lets a patch wait a day and a minor three, and leaves majors, betas and unsupported releases alone', () => {
  const day = 24 * 60 * 60_000
  expect(releaseWaitMs('0.12.1', '0.12.0')).toBe(day)
  expect(releaseWaitMs('0.13.0', '0.12.0')).toBe(3 * day)
  expect(['0.13.0', '1.0.0', '0.13.0-beta.1', '0.8.0'].map(supportedSimlock)).toEqual([true, false, false, false])
})

it('keeps using what an earlier Ramu set up, and starts new setups from the tested pair', () => {
  rmSync(join(root, 'tools', 'simlock.json'))
  expect(activeSimlock()).toBe('0.9.0')
  place({ simlock: '0.12.0', agentDevice: '0.22.4' })
  expect(activeSimlock()).toBe('0.12.0')
  chooseSimlock({ active: '0.8.0' })
  expect(activeSimlock()).toBe('0.12.0')
})

it('checks a new pair beside the running one, and names the setting or command that is gone', async () => {
  const made = host()
  await made.ready()
  await checkInstalled(NEW, made.settings(), exec)
  broken = { setting: 'capabilities.stream.fps' }
  await expect(checkInstalled(NEW, made.settings(), exec)).rejects.toThrow(
    /does not accept the setting capabilities\.stream\.fps/,
  )
  broken = { help: 'baseline' }
  await expect(checkInstalled(NEW, made.settings(), exec)).rejects.toThrow(/no longer has the command “baseline”/)
  broken = { help: 'longpress' }
  await expect(checkInstalled(NEW, made.settings(), exec)).rejects.toThrow(IncompatiblePair)
  expect(steps).toEqual(['start 0.9.0'])
  unchanged()
})

it('moves both together, starts the new pair once with its own agent-device, and keeps the last one', async () => {
  const made = host()
  await made.ready()
  expect(await moveToPair(made, NEW, idle, exec)).toBe(true)
  expect(steps).toEqual(['start 0.9.0', 'stop 0.9.0', 'start 0.13.0'])
  expect(settings({ SIMLOCK_HOME: home })['capabilities.agent-device.command']).toContain('simlock-0.13.0')
  expect(simlockChoice()).toEqual({ active: '0.13.0', previous: '0.9.0' })
  expect(simlockReleases()).toEqual(['0.13.0', '0.9.0'])
})

it.each([
  ['another protocol', { protocol: 4 }, /protocol 3, but agent-device 0\.23\.1 speaks 4/],
  ['a daemon that does not start', { start: true }, /could not start/],
  ['starting points that are gone', { lostStartingPoint: true }, /starting points/],
  ['a missing device route', { route: 'rotate' }, /no longer has “rotate”/],
])('goes back to the working pair and its data after %s', async (_what, fault, reason) => {
  const made = host()
  await made.ready()
  broken = fault
  await expect(moveToPair(made, NEW, idle, exec)).rejects.toThrow(reason)
  unchanged()
  expect((await made.request('/v1/leases')).status).toBe(200)
})

it('waits while a device is in use, here or by another Ramu on this computer', async () => {
  const made = host()
  await made.ready()
  expect(await moveToPair(made, NEW, () => true, exec)).toBe(false)
  leases = [{ id: 'theirs' }]
  expect(await moveToPair(made, NEW, idle, exec)).toBe(false)
  expect(steps).toEqual(['start 0.9.0'])
  unchanged()
})

it('makes a thread that asks for a device during the move wait for it', async () => {
  const made = host()
  await made.ready()
  const moving = moveToPair(made, NEW, idle, exec)
  await vi.waitFor(() => expect(steps).toContain('stop 0.9.0'))
  await made.ready()
  expect(running).toBe('0.13.0')
  expect(await moving).toBe(true)
})

it('goes back in one step, with the data the older release can read', async () => {
  const made = host()
  await made.ready()
  await expect(goBackToPair(made, idle, exec)).rejects.toThrow(/no earlier version/)
  await moveToPair(made, NEW, idle, exec)
  expect(await goBackToPair(made, idle, exec)).toBe(true)
  unchanged()
  expect(simlockChoice()).toEqual({ active: '0.9.0', previous: '0.13.0' })
})

describe('by itself', () => {
  const DAY = 24 * 60 * 60_000
  let saved: ReturnType<ConstructorParameters<typeof SimlockUpdates>[0]['read']>
  let automatic: boolean
  let enabled: boolean
  let inUse: boolean
  /** The agent-device npm really gives, when it is not the one the release names. */
  let delivered: { agentDevice?: string; integrity?: string }
  let installs: string[]

  /** npm's registry: the new Simlock, and the agent-device it names. */
  const registry = async (url: string) => {
    const path = url.replace('https://registry.npmjs.org/', '')
    if (path === 'simlock')
      return JSON.stringify({
        'dist-tags': { latest: NEW.simlock },
        versions: { [NEW.simlock]: { dist: { integrity: 'sha512-simlock' } } },
      })
    if (path === `simlock/${NEW.simlock}`)
      return JSON.stringify({ version: NEW.simlock, dependencies: { '@agent-device/proxy': NEW.agentDevice } })
    if (path === `agent-device/${NEW.agentDevice}`)
      return JSON.stringify({ version: NEW.agentDevice, dist: { integrity: 'sha512-agent' } })
    throw new Error(`Release source returned HTTP 404 for ${path}`)
  }
  const run: Exec = async (file, args, env, timeoutMs) => {
    if (file !== 'npm') return args[1] === '--version' ? NEW.simlock : exec(file, args, env, timeoutMs)
    installs.push(args.slice(-2).join(' '))
    place({ ...NEW, ...(delivered.agentDevice ? { agentDevice: delivered.agentDevice } : {}) })
    writeFileSync(
      join(root, 'tools', `simlock-${NEW.simlock}`, 'node_modules/.package-lock.json'),
      JSON.stringify({
        packages: {
          'node_modules/simlock': { integrity: 'sha512-simlock' },
          'node_modules/agent-device': { integrity: delivered.integrity ?? 'sha512-agent' },
        },
      }),
    )
    return ''
  }
  const made = (waits = false) =>
    new SimlockUpdates(
      {
        read: () => saved,
        write: (next) => void (saved = next),
        automatic: () => automatic,
        checks: () => true,
        waits: () => waits,
        busy: async () => (inUse ? 'A thread is using a test device.' : null),
        changed: () => {},
        simlock: host(),
        enabled: () => enabled,
        inUse: () => inUse,
      },
      { read: registry, exec: run, npm: 'npm', idleCheckMs: 5 },
    )
  /** One scheduled look, as the timer makes it. */
  const look = async (updates: SimlockUpdates) => {
    await updates.check()
    await updates.update(false).catch(() => {})
  }

  beforeEach(() => {
    rmSync(join(root, 'tools', `simlock-${NEW.simlock}`), { recursive: true })
    saved = {}
    automatic = true
    enabled = true
    inUse = false
    delivered = {}
    installs = []
  })

  it('finds a newer Simlock, installs it with the agent-device it names, and removes the oldest pair', async () => {
    place({ simlock: '0.9.1', agentDevice: '0.21.42' })
    const updates = made()
    await look(updates)
    expect(installs).toEqual(['simlock@0.13.0 agent-device@0.23.1'])
    expect(running).toBe('0.13.0')
    expect(simlockReleases()).toEqual(['0.13.0', '0.9.0'])
    expect(updates.status()).toMatchObject({
      installedVersion: '0.13.0',
      updateAvailable: false,
      previousVersion: '0.9.0',
    })
  })

  it('offers a new minor only after three days, unless the person takes it', async () => {
    const updates = made(true)
    chooseSimlock({ active: '0.12.0' })
    place({ simlock: '0.12.0', agentDevice: '0.22.4' })
    const seen = (days: number) =>
      (saved = { ...saved, seen: { [NEW.simlock]: new Date(Date.now() - days * DAY).toISOString() } })
    await updates.check()
    seen(2)
    expect(updates.status()).toMatchObject({ updateAvailable: false, waitingVersion: '0.13.0' })
    await updates.update(false)
    expect(installs).toEqual([])
    seen(4)
    expect(updates.status()).toMatchObject({ updateAvailable: true, supportedVersion: '0.13.0' })
  })

  it.each([
    ['a mismatched protocol', () => (broken = { protocol: 4 }), /speaks 4/],
    ['a removed command', () => (broken = { help: 'baseline' }), /no longer has the command “baseline”/],
    ['a removed setting', () => (broken = { setting: 'http.port' }), /does not accept the setting http\.port/],
    ['a daemon that does not start', () => (broken = { start: true }), /could not start/],
    ['another agent-device', () => (delivered = { agentDevice: '0.21.41' }), /do not match what npm published/],
    ['a changed package', () => (delivered = { integrity: 'sha512-other' }), /do not match what npm published/],
  ])('stays on the working pair after %s, says why, and does not try it again', async (_what, fault, reason) => {
    fault()
    const updates = made()
    await host().ready()
    await look(updates)
    unchanged()
    expect(simlockReleases()).toEqual(['0.9.0'])
    expect(updates.status()).toMatchObject({ installedVersion: '0.9.0', problem: expect.stringMatching(reason) })
    await look(updates)
    expect(installs).toHaveLength(1)
  })

  it('waits while a device is in use, tells the person who asks, and goes on once it is free', async () => {
    inUse = true
    const updates = made()
    await expect(updates.update(true)).rejects.toThrow('A thread is using a test device.')
    const work = look(updates)
    await vi.waitFor(() => expect(updates.status().phase).toBe('waiting'))
    expect(activeSimlock()).toBe('0.9.0')
    inUse = false
    await work
    expect(running).toBe('0.13.0')
  })

  it('waits for another Ramu’s device without blaming the release', async () => {
    leases = [{ id: 'theirs' }]
    const updates = made()
    await updates.check()
    await expect(updates.update(true)).rejects.toThrow(/in use/)
    expect(saved.failed).toBeUndefined()
    unchanged()
    leases = []
    await updates.update(true)
    expect(running).toBe('0.13.0')
  })

  it('moves only when asked with the setting off, and not at all with test devices off', async () => {
    automatic = false
    const updates = made()
    vi.stubEnv('RAMU_FAKE_AGENT', '')
    updates.start(0)
    await vi.waitFor(() => expect(saved.releases).toBeDefined())
    updates.close()
    expect(installs).toEqual([])
    expect(updates.status()).toMatchObject({ automatic: false, supportedVersion: '0.13.0' })
    enabled = false
    expect(updates.status().automatic).toBeUndefined()
    await made().update(true)
    expect(installs).toEqual([])
    enabled = true
    await made().update(true)
    expect(running).toBe('0.13.0')
  })

  it('does not return by itself to a release the person went back from', async () => {
    const updates = made()
    await look(updates)
    await updates.rollBack()
    unchanged()
    await look(updates)
    expect(installs).toHaveLength(1)
    expect(updates.status()).toMatchObject({ installedVersion: '0.9.0', updateAvailable: true })
  })
})
