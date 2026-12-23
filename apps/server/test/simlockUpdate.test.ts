import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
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
  updateRule,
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

it('installs a patch at once, a minor after a few days, and never a major, an older or an unfinished release', () => {
  const now = Date.now()
  const daysAgo = (days: number) => now - days * 24 * 60 * 60_000
  expect(updateRule('0.12.0', '0.12.1', now, now)).toBe('now')
  expect(updateRule('0.12.0', '0.13.0', daysAgo(1), now)).toBe('later')
  expect(updateRule('0.12.0', '0.13.0', daysAgo(4), now)).toBe('now')
  expect(updateRule('0.12.0', '1.0.0', daysAgo(90), now)).toBe('never')
  expect(updateRule('0.12.0', '0.11.0', daysAgo(90), now)).toBe('never')
  expect(updateRule('0.12.0', '0.13.0-beta.1', daysAgo(90), now)).toBe('never')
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
  place({ simlock: '0.6.0', agentDevice: '0.21.35' })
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
