// Newer Simlock and agent-device pairs: which ones go together, whether one still does everything Ramu relies on, and
// moving to it or back. Nothing here takes a device: every check only reads, or is refused for want of one.
import { mkdir, rm } from 'node:fs/promises'
import { UPDATE_WAIT_MS } from '@ramu/shared/updates'
import { newerVersion } from '@ramu/shared/version'
import {
  BadRelease,
  matchesPublished,
  parseReleases,
  pickRelease,
  ToolUpdates,
  TryLater,
  type ToolUpdatesHost,
} from '../background/toolUpdates'
import { officialText } from '../providers/providers'
import { AgentDeviceSession } from './agentDevice'
import {
  activeSimlock,
  agentDeviceExecutable,
  chooseSimlock,
  execute,
  installedPair,
  installSimlock,
  lastJson,
  OLDEST_SIMLOCK,
  removeSimlock,
  simlock,
  simlockChoice,
  simlockEnvironment,
  simlockHome,
  simlockReleases,
  simlockToolDir,
  TESTED_PAIR,
  type Exec,
  type SimlockCatalog,
  type SimlockHost,
  type SimlockPair,
  type SimlockProbe,
  type SimlockStatus,
} from './simlock'

const STABLE = /^\d+\.\d+\.\d+$/
/** A new minor release waits this long, so one that is withdrawn or fixed at once never reaches anyone by itself. */
const MINOR_WAIT_MS = 3 * UPDATE_WAIT_MS

/** What npm says about one Simlock release. */
interface SimlockManifest {
  version: string
  dependencies?: Record<string, string>
}

/**
 * The agent-device a Simlock release belongs with. Simlock builds in agent-device's proxy at an exact version, released
 * together with agent-device under the same number, so that is the version Simlock was tested against. Null when it
 * does not say; the newest is tried then, and the protocol check at start decides.
 */
export function declaredAgentDevice(manifest: SimlockManifest): string | null {
  const declared = manifest.dependencies?.['@agent-device/proxy'] ?? manifest.dependencies?.['agent-device']
  return declared && STABLE.test(declared) ? declared : null
}

/**
 * How long a new release waits. Both tools are 0.x and Simlock has so far released only minors, so holding every minor
 * back would mean never updating: a minor waits a few days, a patch a day as everything Ramu updates does, and either
 * is used only when every check passes. A new major waits for a Ramu that supports it.
 */
export const releaseWaitMs = (version: string, installed: string): number =>
  minorOf(version) === minorOf(installed) ? UPDATE_WAIT_MS : MINOR_WAIT_MS
const minorOf = (version: string) => version.split('.', 2).join('.')

/** Releases this Ramu may move to: finished ones it still works with, of the major version it was checked with. */
export const supportedSimlock = (version: string): boolean =>
  STABLE.test(version) &&
  !newerVersion(OLDEST_SIMLOCK, version) &&
  version.split('.')[0] === TESTED_PAIR.simlock.split('.')[0]

/** A release that does not do what Ramu relies on, in words for Settings. */
export class IncompatiblePair extends BadRelease {}

/**
 * Simlock commands Ramu runs, with what their help must still name. Asked of whole commands only: help for one
 * subcommand (`token create --help`) starts a daemon first, which cannot run beside the one in use.
 */
const SIMLOCK_COMMANDS: [string, string[]][] = [
  ['status', ['--json']],
  ['catalog', ['--json']],
  ['doctor', []],
  ['daemon', ['start', 'stop', 'status']],
  ['token', ['create', '--role', 'agent', 'operator', '--label', 'list', 'revoke']],
  ['baseline', ['save', '--lease', '--note', 'list', '--json', 'remove', '--yes']],
  ['release', ['<lease-id>']],
]

/** agent-device commands Ramu runs, with the options it passes. */
const AGENT_DEVICE_COMMANDS: [string, string[]][] = [
  ['connect', ['--daemon-base-url', '--force']],
  ['open', ['--platform', '--device', '--os', '--device-baseline', '--relaunch', '--timeout']],
  ['snapshot', ['-i']],
  ['press', ['@ref']],
  ['longpress', ['@ref', 'durationMs']],
  ['fill', ['@ref']],
  ['type', ['<text>']],
  ['swipe', ['<x1>']],
  ['back', []],
  ['home', []],
  ['app-switcher', []],
  ['keyboard', ['dismiss', 'enter']],
  ['close', []],
]
const CHECK_TIMEOUT_MS = 60_000

const checkHome = () => `${simlockHome()}-check`

/**
 * Checks an installed pair beside the running one, without a daemon and in a folder of its own: both programs run on
 * this Ramu, every setting is accepted, and every command still has the options Ramu passes.
 */
export async function checkInstalled(
  pair: SimlockPair,
  settings: Record<string, string>,
  exec: Exec = execute,
): Promise<void> {
  const dir = simlockToolDir(pair.simlock)
  const home = checkHome()
  const run = (args: string[]) => simlock(args, exec, { dir, home, timeoutMs: CHECK_TIMEOUT_MS })
  const agentDevice = (args: string[]) =>
    exec(agentDeviceExecutable(dir), args, simlockEnvironment(dir, home), CHECK_TIMEOUT_MS)
  await rm(home, { recursive: true, force: true })
  await mkdir(home, { recursive: true, mode: 0o700 })
  try {
    const answered = await agentDevice(['--version']).catch((error: unknown) => {
      throw new IncompatiblePair(`agent-device ${pair.agentDevice} does not start: ${words(error)}`)
    })
    if (!answered.includes(pair.agentDevice))
      throw new IncompatiblePair(`Installed agent-device ${answered.trim()}, expected ${pair.agentDevice}.`)
    for (const [key, value] of Object.entries(settings))
      await run(['config', 'set', key, value]).catch((error: unknown) => {
        throw new IncompatiblePair(`Simlock ${pair.simlock} does not accept the setting ${key}: ${words(error)}`)
      })
    for (const [command, needs] of SIMLOCK_COMMANDS) {
      const help = await run([command, '--help']).catch(() => '')
      requireWords(`Simlock ${pair.simlock}`, command, help, needs)
    }
    for (const [command, needs] of AGENT_DEVICE_COMMANDS) {
      const help = await agentDevice(['help', command]).catch(() => '')
      requireWords(`agent-device ${pair.agentDevice}`, command, help, needs)
    }
  } finally {
    await rm(home, { recursive: true, force: true })
  }
}

function requireWords(tool: string, command: string, help: string, needs: string[]) {
  if (!/usage/i.test(help)) throw new IncompatiblePair(`${tool} no longer has the command “${command}”.`)
  const missing = needs.find((word) => !help.includes(word))
  if (missing) throw new IncompatiblePair(`${tool} no longer has “${missing}” in the command “${command}”.`)
}

const words = (error: unknown) => (error instanceof Error ? error.message : String(error)).split('\n')[0]!.slice(0, 200)

/** agent-device starts after Simlock itself: looks half a second apart while it starts, and once it said it cannot. */
const STARTING_LOOKS = 120
const REFUSED_LOOKS = 10

/**
 * Checks the pair the daemon now runs: its version, the protocol both sides speak, the shape of each answer Ramu reads,
 * the saved starting points, and a device listing through agent-device, as an agent's first command goes.
 */
export async function verifyRunning(
  pair: SimlockPair,
  startingPoints: string[],
  daemon: SimlockProbe,
  exec: Exec = execute,
  pause: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms)),
): Promise<void> {
  const read = async <T>(args: string[], what: string, right: (value: T) => boolean): Promise<T> => {
    const value = lastJson<T>(await daemon.run(args))
    if (!right(value)) throw new IncompatiblePair(`Simlock ${pair.simlock} answers ${what} differently.`)
    return value
  }
  const status = () =>
    read<SimlockStatus>(
      ['status', '--json'],
      'its status',
      (value) => [value.devices, value.leases, value.waiting].every(Array.isArray) && !!value.capacity,
    )
  let now = await status()
  // Another Ramu here started the other release meanwhile: nothing is wrong with this one.
  if (now.daemon?.version && now.daemon.version !== pair.simlock)
    throw new Error(`Simlock ${now.daemon.version} is running instead of ${pair.simlock}.`)
  if (now.capabilities) {
    const of = (name: string) => now.capabilities?.find((entry) => entry.name === name)
    for (const name of ['agent-device', 'input', 'stream'])
      if (!of(name) || of(name)!.state === 'off')
        throw new IncompatiblePair(`Simlock ${pair.simlock} no longer offers “${name}”.`)
    for (let look = 0; of('agent-device')?.state !== 'available'; look++) {
      if (look >= (of('agent-device')?.reason === 'starting' ? STARTING_LOOKS : REFUSED_LOOKS))
        throw new IncompatiblePair(
          `agent-device ${pair.agentDevice} did not start: ${of('agent-device')?.reason ?? 'no reason given'}.`,
        )
      await pause(500)
      now = await status()
    }
  }
  const token = await daemon.createToken()
  try {
    await checkProtocol(pair, daemon, token.secret)
    const session = new AgentDeviceSession('ramu-check', token.secret, (args, env, timeoutMs) =>
      exec(agentDeviceExecutable(), args, env, Math.min(timeoutMs, CHECK_TIMEOUT_MS)),
    )
    const listed = await session
      .connect()
      .then(() => session.command<{ devices?: unknown }>(['devices']))
      .catch((error: unknown) => {
        throw new IncompatiblePair(`agent-device ${pair.agentDevice} could not list devices: ${words(error)}`)
      })
    if (!Array.isArray(listed.devices))
      throw new IncompatiblePair(`agent-device ${pair.agentDevice} lists devices differently.`)
    await session.command(['disconnect']).catch(() => {})
  } finally {
    await daemon.revokeToken(token.id)
  }
  await read<SimlockCatalog>(['catalog', '--json'], 'its catalog', (value) => Array.isArray(value.platforms))
  await read<{ tokens?: unknown }>(['token', 'list'], 'its tokens', (value) => Array.isArray(value.tokens))
  const saved = await read<{ baselines: { name: string }[] }>(
    ['baseline', 'list', '--json'],
    'its starting points',
    (value) => Array.isArray(value.baselines),
  )
  if (startingPoints.some((name) => !saved.baselines.some((entry) => entry.name === name)))
    throw new IncompatiblePair(`Simlock ${pair.simlock} does not keep the saved starting points.`)
  await checkRoutes(pair, daemon)
}

async function checkProtocol(pair: SimlockPair, daemon: SimlockProbe, secret: string) {
  interface Side {
    version?: string
    rpcProtocolVersion?: number
  }
  const response = await daemon.send('/v1/agent-device/health', {}, secret)
  const health = response.ok ? ((await response.json()) as Side & { upstream?: Side }) : null
  const [front, behind] = [health?.rpcProtocolVersion, health?.upstream?.rpcProtocolVersion]
  if (typeof front !== 'number' || typeof behind !== 'number')
    throw new IncompatiblePair(
      `Simlock ${pair.simlock} and agent-device ${pair.agentDevice} do not say their protocol.`,
    )
  if (front !== behind)
    throw new IncompatiblePair(
      `Simlock ${pair.simlock} speaks agent-device protocol ${front}, but agent-device ${pair.agentDevice} speaks ${behind}.`,
    )
  if (health?.upstream?.version !== pair.agentDevice)
    throw new IncompatiblePair(
      `Simlock ${pair.simlock} runs agent-device ${health?.upstream?.version ?? 'of an unknown version'}, not ${pair.agentDevice}.`,
    )
}

/** The daemon's HTTP routes, asked about a lease that does not exist: a route that is gone answers without an error code. */
async function checkRoutes(pair: SimlockPair, daemon: SimlockProbe) {
  const leases = await daemon.send('/v1/leases')
  if (!leases.ok || !Array.isArray(((await leases.json()) as { leases?: unknown }).leases))
    throw new IncompatiblePair(`Simlock ${pair.simlock} answers its leases differently.`)
  for (const [route, body] of [
    ['renew', undefined],
    ['rotate', JSON.stringify({ orientation: 'portrait' })],
  ] as const) {
    const response = await daemon.send(`/v1/leases/ramu-check/${route}`, {
      method: 'POST',
      ...(body ? { body, headers: { 'content-type': 'application/json' } } : {}),
    })
    const answer = (await response.json().catch(() => null)) as { error?: { code?: string } } | null
    if (answer?.error?.code !== 'UNKNOWN_LEASE')
      throw new IncompatiblePair(`Simlock ${pair.simlock} no longer has “${route}” for a device.`)
  }
  const stop = new AbortController()
  const events = await daemon.send('/v1/events/stream', { signal: stop.signal })
  stop.abort()
  if (!events.ok) throw new IncompatiblePair(`Simlock ${pair.simlock} no longer reports device events.`)
}

/**
 * Moves test devices to an installed and checked pair, or leaves them as they were: false while a device is in use,
 * an error when the pair failed. The pair it moved from is kept to go back to.
 */
export async function moveToPair(
  host: SimlockHost,
  pair: SimlockPair,
  busy: () => boolean,
  exec: Exec = execute,
): Promise<boolean> {
  const saved = (await host.baselines()).map((entry) => entry.name)
  return host.switchTo(pair.simlock, { busy, verify: (daemon) => verifyRunning(pair, saved, daemon, exec) })
}

/** Goes back to the pair used before; false while a device is in use. */
export async function goBackToPair(host: SimlockHost, busy: () => boolean, exec: Exec = execute): Promise<boolean> {
  const previous = simlockChoice()?.previous
  const pair = previous ? installedPair(previous) : null
  if (!pair) throw new Error('There is no earlier version to go back to.')
  // Starting points saved since the update may not be readable by the older release, so none is asked for.
  return host.switchTo(pair.simlock, { busy, back: true, verify: (daemon) => verifyRunning(pair, [], daemon, exec) })
}

const REGISTRY = 'https://registry.npmjs.org'

export interface SimlockUpdatesHost extends ToolUpdatesHost {
  simlock: SimlockHost
  /** Whether test devices are on here: turned off, nothing is looked for, installed or started. */
  enabled(): boolean
  /** Whether a thread here has, opens or saves a device at this moment. */
  inUse(): boolean
}

/** Keeps Ramu's own Simlock and agent-device current, always as a pair that belongs together. */
export class SimlockUpdates extends ToolUpdates {
  constructor(
    host: SimlockUpdatesHost,
    {
      read = officialText,
      exec = execute,
      npm,
      idleCheckMs,
    }: { read?: (url: string) => Promise<string>; exec?: Exec; npm?: string; idleCheckMs?: number } = {},
  ) {
    const current = () => (host.enabled() ? activeSimlock() : null)
    /** The agent-device npm published for the release being installed, with the integrity of its package. */
    let published: { version: string; integrity: string } | null = null
    const manifest = async <T>(path: string) => JSON.parse(await read(`${REGISTRY}/${path}`)) as T
    const matching = async (version: string) => {
      if (version === TESTED_PAIR.simlock) return TESTED_PAIR.agentDevice
      return declaredAgentDevice(await manifest<SimlockManifest>(`simlock/${version}`)) ?? 'latest'
    }
    super(
      {
        name: 'Simlock',
        tested: TESTED_PAIR.simlock,
        // A test service must not change the tools of the person whose computer it runs on.
        runsHere: () => process.platform !== 'win32' && !process.env.RAMU_FAKE_AGENT,
        supports: supportedSimlock,
        waitMs: (version) => releaseWaitMs(version, activeSimlock() ?? TESTED_PAIR.simlock),
        releases: async () => parseReleases(await read(`${REGISTRY}/simlock`), 'Simlock'),
        pick: (found) => pickRelease(found, supportedSimlock, TESTED_PAIR.simlock),
        installation: () => {
          const installed = activeSimlock()
          return {
            installedVersion: installed,
            supportedVersion: TESTED_PAIR.simlock,
            updateAvailable: !!installed && newerVersion(TESTED_PAIR.simlock, installed),
            managed: host.enabled(),
          }
        },
        current,
        active: () => {
          const choice = simlockChoice()
          return choice && { version: choice.active, previous: choice.previous }
        },
        setActive: ({ version, previous }) => chooseSimlock({ active: version, previous }),
        installed: (version) => !!installedPair(version),
        versions: simlockReleases,
        install: async (version) => {
          const found = await manifest<{ version?: string; dist?: { integrity?: string } }>(
            `agent-device/${await matching(version)}`,
          )
          if (!found.version || !STABLE.test(found.version) || !found.dist?.integrity)
            throw new Error('npm does not list the agent-device it needs.')
          published = { version: found.version, integrity: found.dist.integrity }
          await installSimlock(exec, npm, { simlock: version, agentDevice: found.version })
        },
        verify: async (version, integrity) => {
          const dir = simlockToolDir(version)
          const pair = installedPair(version)
          if (
            !pair ||
            !published ||
            pair.agentDevice !== published.version ||
            !matchesPublished(dir, 'simlock', integrity) ||
            !matchesPublished(dir, 'agent-device', published.integrity)
          )
            throw new IncompatiblePair('its packages do not match what npm published')
          await checkInstalled(pair, host.simlock.settings(dir), exec)
          return null
        },
        swap: async ({ version }, back) => {
          // A working pair that does not answer says nothing about the new one.
          await host.simlock.ready().catch((error: unknown) => {
            throw new TryLater(`Simlock ${activeSimlock()} does not answer: ${words(error)}`)
          })
          if (back) return goBackToPair(host.simlock, host.inUse, exec)
          return moveToPair(host.simlock, installedPair(version)!, host.inUse, exec)
        },
        remove: removeSimlock,
      },
      host,
      idleCheckMs,
    )
  }
}
