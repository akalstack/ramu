import { createHash } from 'node:crypto'
import { StaleRead } from '../background/staleRead'
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative, resolve } from 'node:path'
import {
  ComputerNotRun,
  type ComputerAction,
  type ComputerBackend,
  type ComputerCapture,
  type ComputerModifier,
  type ComputerTarget,
} from '@ramu/shared/computerBridge'
import {
  pngSize,
  testDeviceItemName,
  type PlatformReadiness,
  type TestDeviceLease,
  type TestDeviceStartingPoint,
  type TestDeviceModel,
  type TestDeviceOrientation,
  type TestDevicePlace,
  type TestDeviceStatus,
  type TestDeviceWaiting,
  type TestPlatform,
} from '@ramu/shared/testDevices'
import { redactSecrets } from '@ramu/shared/secrets'
import { AgentDeviceSession, type DeviceElement } from './agentDevice'
import { refNumber } from '@ramu/shared/screenOutline'
import { deviceOutline, tellsLittle } from './deviceOutline'
import { DeviceVideoFeed } from './deviceVideo'
import { DeviceInput } from './deviceInput'
import {
  androidKeyCode,
  androidModifiers,
  deviceNavigation,
  hidModifiers,
  hidUsage,
  TEST_DEVICE_KEYS,
} from './deviceKeyCodes'
import {
  simlock,
  simlockBytes,
  SimlockHost,
  simlockInstalled,
  simlockUrl,
  chosenConfig,
  processTable,
  simlockToolDir,
  TESTED_PAIR,
  type SimlockCatalog,
  type SimlockLease,
} from './simlock'

/** How many times an agent's look reads the elements while the screen keeps changing under it. */
const ELEMENT_READS = 2

const ANDROID_GRAVITY: Record<TestDeviceOrientation, string> = {
  portrait: '0:9.81:0',
  'landscape-left': '9.81:0:0',
  'portrait-upside-down': '0:-9.81:0',
  'landscape-right': '-9.81:0:0',
}
const ANDROID_ROTATION: Record<TestDeviceOrientation, string> = {
  portrait: '0',
  'landscape-left': '1',
  'portrait-upside-down': '2',
  'landscape-right': '3',
}
const ANDROID_LANDSCAPE_NATIVE: Record<TestDeviceOrientation, TestDeviceOrientation> = {
  portrait: 'landscape-right',
  'landscape-left': 'portrait',
  'portrait-upside-down': 'landscape-left',
  'landscape-right': 'portrait-upside-down',
}

/** The thread's tools for test devices, which work beside its computer and browser. */
export const TEST_DEVICE_GUIDE = `To check an app on an iOS Simulator or Android emulator, call test_device_open with a platform (and a model and system from test_device_list when one matters). The thread gets a fresh device of its own, kept until the thread lets go, and waits in line while the host is full. Build the app with the repository's own commands, install it with test_device_install (a path inside the workspace: a .app for iOS, an .apk for Android) and start it with test_device_launch. Then call test_device_observe: it reads the screen as an outline, the same on iOS and Android, where each control has a [ref] that test_device_tap, test_device_type (which replaces what that field holds), test_device_scroll and test_device_drag take. Refs belong to that one observation; prefer them to coordinates, which need a picture. A picture comes with the first look and when the outline says too little; pass picture=true when the look matters, as when you check a design. test_device_wait waits for words to come or go. Use and test_device_key for keys and shortcuts (arrows, Backspace, Tab, letters with modifiers) and the device actions Back, Home, DismissKeyboard and AppSwitcher. Every action uses the latest observationId (pass it explicitly or omit it after observing), consumes it, and returns what it changed with the next one. The device is separate from the computer and the browser: use each with its own tools, at the same time when that helps. If the person takes control, stop acting and wait. If they stop it, do not open another in this turn. To see an animation or a quick change, record it: test_device_record_start, act, then recording_stop, and recording_pictures to look closer. test_device_logs reads the app's recent logs and test_device_rotate turns an iOS Simulator or Android emulator. If the device restarts, Ramu tells you; launch the app again. When the repository has a starting point (a device the person saved, set up and signed in), test_device_open opens a copy of it and says so; pass fresh: true only to test from a new device, such as the app's first run.`

/** One thread's device: its agent-device session, the Simlock lease that session holds, and how to reach the device. */
interface Held {
  taskId: string
  platform: TestPlatform
  session: AgentDeviceSession
  tokenId: string
  /** The thread's own Simlock token, for what only a lease's holder may do. Held in memory only. */
  token: string
  leaseId: string
  /** The simulator UDID or the emulator's adb serial. */
  address: string
  name: string
  since: number
  /** Screenshot pixels per element point, learned from the first capture: the agent's clicks are in these. */
  scale: number
  /** Video pixels per point while someone watches live video: the person's taps are in these. */
  viewerScale: number | null
  /** The screen's size in points, from the first element snapshot. */
  points: number | null
  pointsHigh: number | null
  /** The person's own input over the lease's input socket, opened when they first touch the screen. */
  input: DeviceInput | null
  /** The live picture, shared by everyone watching this thread. */
  video: DeviceVideoFeed | null
  /** The device's own process, for Resources: a simulator's launchd_sim or an emulator's qemu. */
  pid: number | null
  /** The first snapshot starts agent-device's runner; it runs right after opening so the agent's first look is quick. */
  warm: Promise<void>
  /** Where each element of the agent's last look stands, in points. Reading the screen for anything else renews the refs. */
  places: Map<number, DeviceElement['rect']>
  /** What was opened, so a thread asking for another model or system gets it instead of this one. */
  model: string | null
  os: string | null
  /** A copy of the project's starting point, so not what a thread asking for a new device wants. */
  copied: boolean
  /** When an agent or a viewer last used it; a device left alone is given back. */
  lastUse: number
}

/** The device's own process in `ps` output: launchd_sim with the simulator's UDID, or qemu on the emulator's port. */
export function processFor(table: string, platform: TestPlatform, address: string): number | null {
  const port = /^emulator-(\d+)$/.exec(address)?.[1]
  for (const line of table.split('\n')) {
    const match = /^\s*(\d+)\s+(.*)$/.exec(line)
    if (!match) continue
    const command = match[2]!
    if (platform === 'ios' && command.includes('launchd_sim') && command.includes(address)) return Number(match[1])
    if (platform === 'android' && port && /qemu-system/.test(command) && command.includes(`-port ${port}`))
      return Number(match[1])
  }
  return null
}

/**
 * The element that covers the screen, which its scale is measured by. A system alert is listed alone, as the first
 * element and narrower than the screen: measured by it, every point was off and taps missed.
 */
export const screenElement = (elements: readonly DeviceElement[]): DeviceElement | undefined =>
  elements.find((element) => element.depth === 0 && element.kind !== 'alert')

/** What this host can lease: models with an installed system, each platform's own phone, and whether Simlock answered. */
interface HostCatalog {
  models: Record<TestPlatform, TestDeviceModel[]>
  phones: Record<TestPlatform, string | null>
  read: boolean
}

/** The checklist row for a platform whose tools are in place but have no system for a device to run. */
const NO_SYSTEM: Record<TestPlatform, PlatformReadiness['missing'][number]> = {
  ios: {
    item: 'ios-runtime',
    name: testDeviceItemName('ios-runtime'),
    fix: 'Xcode has no iOS Simulator runtime. Download the iOS platform in Xcode → Settings → Components, or run xcodebuild -downloadPlatform iOS.',
  },
  android: {
    item: 'android-system-image',
    name: testDeviceItemName('android-system-image'),
    fix: 'The Android SDK has no system image. Install one in Android Studio → SDK Manager → SDK Platforms.',
  },
}

/** A device nobody has used or watched for this long goes back to Simlock, which deletes it. */
export const TEST_DEVICE_IDLE_MS = 30 * 60_000
/** How often held devices are renewed. Simlock's leases last five minutes, so a few misses still lose none. */
const TEST_DEVICE_KEEP_MS = 60_000

interface Opening {
  taskId: string
  platform: TestPlatform
  startedAt: number
  /** Set once the session exists, so Stop waiting can withdraw the request. */
  session?: AgentDeviceSession
  /** Stopped while it was still opening, which can be before there is a session to close. */
  cancelled?: boolean
}

/** What a thread asks for: a platform, and optionally a model and system from the catalog. */
/** What a thread was given: its device, and whether it opened from the project's starting point. */
export interface Opened {
  name: string
  platform: TestPlatform
  /** `used`, or why the starting point could not be used. */
  startingPoint?: string
}

export interface OpenRequest {
  platform: TestPlatform
  model?: string
  os?: string
  /** A new device even when the thread's project has a starting point. */
  fresh?: boolean
}

/**
 * The name a project's starting point on one platform is saved under: this Ramu's own label, so another profile's are
 * left alone, then the platform and the project, which a listing reads back. Simlock allows a-z, 0-9, '.', '_' and '-'.
 */
/**
 * What test_device_list tells an agent: each platform's readiness and models, the default models and the device this
 * thread holds, narrowed to one `platform` and to models whose name has `query`.
 */
export function testDeviceList(
  status: TestDeviceStatus,
  taskId: string,
  { platform, query }: { platform?: TestPlatform; query?: string } = {},
) {
  const words = query?.toLowerCase()
  const of = (name: TestPlatform) => ({
    ready: status[name].ready,
    unsupported: status[name].unsupported,
    models: words
      ? status.models[name].filter((model) => model.name.toLowerCase().includes(words))
      : status.models[name],
  })
  return {
    ...(platform !== 'android' ? { ios: of('ios') } : {}),
    ...(platform !== 'ios' ? { android: of('android') } : {}),
    defaults: platform ? { [platform]: status.defaults[platform] } : status.defaults,
    held: status.inUse.find((entry) => entry.taskId === taskId) ?? null,
  }
}

export function startingPointName(label: string, projectId: string, platform: TestPlatform): string {
  const profile = label.replace(/^ramu:/, '')
  const project = /^[a-z0-9-]{1,36}$/.test(projectId)
    ? projectId
    : createHash('sha256').update(projectId).digest('hex').slice(0, 32)
  return `ramu-${profile}-${platform}-${project}`
}

/** The project and platform of a starting point this Ramu saved, or null for one it did not. */
export function startingPointOf(label: string, name: string): { platform: TestPlatform; project: string } | null {
  const match = new RegExp(`^ramu-${label.replace(/^ramu:/, '')}-(ios|android)-([a-z0-9-]{1,36})$`).exec(name)
  return match ? { platform: match[1] as TestPlatform, project: match[2]! } : null
}

type CommandRun = (args: string[]) => Promise<string>

/**
 * Test devices on this host, leased per thread from Simlock: each thread gets a fresh device that no other thread
 * touches, waits in Simlock's queue when the host is full, and its device is deleted when it lets go. Agents never get
 * a shell: commands are fixed programs with checked arguments, and app files must come from inside the workspace.
 */
export class TestDevices {
  private held = new Map<string, Held>()
  private opening = new Map<string, Opening>()
  /** Threads whose device is being saved: its session is still theirs, so another must not open under its name. */
  private saving = new Set<string>()
  /** Device ids per lease, read when a lease is granted, so a device event finds its thread. */
  private leaseDevice = new Map<string, string>()
  private events: AbortController | null = null
  private timer?: NodeJS.Timeout

  constructor(
    private readonly enabled: () => boolean,
    private readonly options: {
      host?: SimlockHost
      /** The project a thread works in, whose starting point its device opens from. */
      projectOf?: (taskId: string) => string | null
      projectName?: (projectId: string) => string | null
      /** The model a thread gets when it names none, as the person chose it. */
      defaults?: () => Partial<Record<TestPlatform, string>>
      /** The person's choices for Simlock: a spare device kept ready, how many may run, slim simulators. */
      choices?: () => { keepWarm: boolean; maxRunning: number | null; slim: boolean }
      /** Tells a thread what happened to its device (a restart, a lost lease) as a system note. */
      notify?: (taskId: string, what: 'lost' | 'restarted', text: string) => void
      /** A thread's device is gone, however that happened: what showed or controlled it ends with it. */
      released?: (taskId: string) => void
      run?: CommandRun
      bytes?: (args: string[]) => Promise<Buffer>
      newSession?: (name: string, token: string) => AgentDeviceSession
      /** `ps` output of pid and command line, for finding a device's own process. */
      processTable?: () => Promise<string>
      platform?: NodeJS.Platform
      arch?: string
    } = {},
  ) {}

  get host() {
    this.options.host ??= new SimlockHost(() => chosenConfig(this.choices()))
    return this.options.host
  }

  private choices() {
    return this.options.choices?.() ?? { keepWarm: false, maxRunning: null, slim: false }
  }

  private applied: string | null = null

  /** Applies the person's choices when they changed since Simlock was last configured, wherever they were changed. */
  private async syncChoices() {
    const wanted = JSON.stringify(chosenConfig(this.choices()))
    if (this.applied === null) this.applied = wanted
    else if (wanted !== this.applied && simlockInstalled()) {
      this.applied = wanted
      await this.host.reconfigure()
    }
  }
  private get platform() {
    return this.options.platform ?? process.platform
  }
  private get arch() {
    return this.options.arch ?? process.arch
  }
  private command(args: string[]) {
    return (this.options.run ?? ((list) => simlock(list)))(args)
  }

  /** Whether a thread has, opens or saves a device at this moment. */
  get inUse(): boolean {
    return !!(this.held.size || this.opening.size || this.saving.size)
  }

  /** Once set up, the daemon is prepared at start so the first open does not wait for it. */
  start() {
    if (simlockInstalled() && this.enabled()) void this.host.ready().catch(() => {})
    this.timer = setInterval(() => {
      void this.keep()
    }, TEST_DEVICE_KEEP_MS)
    this.timer.unref?.()
  }

  /**
   * Keeps each held device until its thread lets go: Simlock ends a lease that is not renewed, and agent-device renews
   * one only while a command runs. A device nobody uses or watches is given back instead, and one Simlock no longer
   * has is let go here too, in case its event was missed.
   */
  async keep(): Promise<void> {
    if (this.held.size) this.follow()
    await Promise.all(
      [...this.held.values()].map(async (device) => {
        if (device.video?.watched) device.lastUse = Date.now()
        if (Date.now() - device.lastUse > TEST_DEVICE_IDLE_MS) return this.releaseThread(device.taskId)
        const response = await this.host
          .request(`/v1/leases/${encodeURIComponent(device.leaseId)}/renew`, { method: 'POST' }, device.token)
          .catch(() => null)
        // Gone, or no longer this thread's (its token was revoked); anything else may pass by the next look.
        const ended = response && [401, 403, 404].includes(response.status)
        if (ended && this.held.get(device.taskId) === device) await this.lost(device)
      }),
    )
  }

  /** Devices threads hold, as process roots for Resources, so each shows its memory and CPU under its thread. */
  processes(): { pid: number; taskId: string; id: string; name: string }[] {
    return [...this.held.values()].flatMap((device) =>
      device.pid
        ? [{ pid: device.pid, taskId: device.taskId, id: `test-device:${device.taskId}`, name: device.name }]
        : [],
    )
  }

  /** Simlock does not report process ids: a simulator's launchd_sim names its UDID, an emulator's qemu its port. */
  private async findProcess(device: Held) {
    const table = await (this.options.processTable ?? processTable)().catch(() => '')
    device.pid = processFor(table, device.platform, device.address)
  }

  async stopAll() {
    clearInterval(this.timer)
    this.events?.abort()
    await Promise.all([...new Set([...this.held.keys(), ...this.opening.keys()])].map((id) => this.releaseThread(id)))
  }

  /** The install **Set up test devices** runs, for a terminal of the person's own. */
  setupCommand(): string {
    return `npm install --prefix "${simlockToolDir(TESTED_PAIR.simlock)}" simlock@${TESTED_PAIR.simlock} agent-device@${TESTED_PAIR.agentDevice}`
  }

  /** Installs the pinned Simlock and agent-device and starts the daemon with Ramu's settings. */
  async setUp() {
    if (this.platform === 'win32') throw new Error('Test devices run on macOS and Linux hosts.')
    await this.host.install()
    await this.host.ready()
  }

  private unsupported(platform: TestPlatform): string | undefined {
    if (this.platform === 'win32') return 'Test devices run on macOS and Linux hosts.'
    if (platform === 'ios' && this.platform !== 'darwin') return 'iOS Simulators run only on a Mac.'
    if (platform === 'ios' && this.arch !== 'arm64') return 'iOS Simulators here need a Mac with Apple silicon.'
    return undefined
  }

  async readiness(catalog: Promise<HostCatalog> = this.catalog()): Promise<Record<TestPlatform, PlatformReadiness>> {
    const [findings, { models, read }] = await Promise.all([
      simlockInstalled() ? this.host.doctor().catch(() => []) : [],
      catalog,
    ])
    const readiness = (platform: TestPlatform): PlatformReadiness => {
      const unsupported = this.unsupported(platform)
      if (unsupported) return { ready: false, unsupported, missing: [] }
      if (!simlockInstalled())
        return {
          ready: false,
          missing: [{ item: 'simlock', name: testDeviceItemName('simlock'), fix: 'Press Set up test devices.' }],
        }
      const missing = findings
        .filter((finding) => finding.platform === platform || finding.platform === null)
        .map((finding) => ({
          item: finding.item,
          name: testDeviceItemName(finding.item),
          fix: finding.remedy ?? finding.message,
        }))
      // Simlock's doctor passes Xcode without its iOS platform, and an SDK without a system image, though no device
      // can then start; only said when nothing else is missing, since a missing tool also empties the catalog.
      if (!missing.length && read && !models[platform].length) missing.push(NO_SYSTEM[platform])
      return { ready: !missing.length, missing }
    }
    return { ios: readiness('ios'), android: readiness('android') }
  }

  /** Models with an installed system to run on, and the phone each platform picks by itself. */
  private async catalog(): Promise<HostCatalog> {
    const empty = { models: { ios: [], android: [] }, phones: { ios: null, android: null }, read: false }
    if (!simlockInstalled() || !this.enabled()) return empty
    const catalog = await this.host.catalog().catch((): SimlockCatalog | null => null)
    if (!catalog) return empty
    const entry = (platform: TestPlatform) => catalog.platforms?.find((candidate) => candidate.platform === platform)
    const models = (platform: TestPlatform): TestDeviceModel[] => {
      const found = entry(platform)
      if (!found) return []
      return found.models
        .map((name) => ({
          name,
          kind: found.modelClasses?.[name] ?? 'phone',
          systems: [...(found.modelRuntimes?.[name] ?? [])].sort((a, b) =>
            b.localeCompare(a, undefined, { numeric: true }),
          ),
        }))
        .filter((model) => model.systems.length)
    }
    return {
      models: { ios: models('ios'), android: models('android') },
      phones: {
        ios: entry('ios')?.classDefaults?.phone ?? null,
        android: entry('android')?.classDefaults?.phone ?? null,
      },
      read: true,
    }
  }

  /**
   * The status reads Simlock several times, which on a busy host has taken over a minute. A reading that is late gives
   * the last one, so Settings never waits on it; anything that changes what it says clears it.
   */
  private readonly lastStatus = new StaleRead(() => this.readStatus(), { freshMs: 2000, lateMs: 3000 })

  status(): Promise<TestDeviceStatus> {
    return this.lastStatus.get()
  }

  /** Something changed what the status says (a choice, a device opened or stopped): the next read is a new one. */
  statusChanged(): void {
    this.lastStatus.clear()
  }

  private async readStatus(): Promise<TestDeviceStatus> {
    // Turned off, reading the status leaves Simlock alone: other Ramus on this computer may be using it.
    if (this.enabled()) await this.syncChoices().catch(() => {})
    const installed = simlockInstalled()
    const catalog = this.catalog()
    const [ready, { models, phones }, waiting, startingPoints] = await Promise.all([
      this.readiness(catalog),
      catalog,
      this.waiting(),
      this.startingPoints(),
    ])
    const chosen = this.options.defaults?.() ?? {}
    // A chosen model that cannot run here any more falls back to the platform's own phone.
    const runnable = (which: TestPlatform, name: string | null | undefined) =>
      name && models[which].some((model) => model.name === name) ? name : null
    const fallback = (which: TestPlatform) =>
      runnable(which, chosen[which]) ??
      runnable(which, phones[which]) ??
      models[which].find((model) => model.kind === 'phone')?.name ??
      null
    return {
      enabled: this.enabled(),
      installed,
      setupCommand: this.setupCommand(),
      ...ready,
      inUse: [...this.held.values()].map((device): TestDeviceLease => ({
        taskId: device.taskId,
        platform: device.platform,
        name: device.name,
        since: device.since,
        ...(this.options.projectOf?.(device.taskId) ? { canSave: true } : {}),
      })),
      waiting,
      models,
      defaults: { ios: fallback('ios'), android: fallback('android') },
      keepWarm: this.choices().keepWarm,
      maxRunning: this.choices().maxRunning,
      slim: this.choices().slim,
      startingPoints,
    }
  }

  /**
   * Threads opening a device, each with its place in Simlock's queue. Simlock names a front request by an id of its
   * own, so waiting requests are matched to opening threads per platform in the order both began.
   */
  async waiting(): Promise<TestDeviceWaiting[]> {
    if (!this.opening.size) return []
    const queue = await this.host
      .status()
      .then((status) => status.waiting)
      .catch(() => [])
    const result: TestDeviceWaiting[] = []
    for (const platform of ['ios', 'android'] as const) {
      const threads = [...this.opening.values()]
        .filter((entry) => entry.platform === platform)
        .sort((a, b) => a.startedAt - b.startedAt)
      const requests = queue
        .filter((entry) => entry.spec?.platform === platform)
        .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0))
      threads.forEach((thread, index) => {
        const request = requests[index]
        result.push({
          taskId: thread.taskId,
          platform,
          position: request?.stage === 'queued' ? (request.queuePosition ?? null) : null,
        })
      })
    }
    return result
  }

  /** Where a thread's device stands, for its card in the thread. */
  async placeOf(taskId: string): Promise<TestDevicePlace> {
    const held = this.held.get(taskId)
    if (held) return { state: 'held', name: held.name }
    if (!this.opening.has(taskId)) return { state: 'none' }
    const entry = (await this.waiting()).find((candidate) => candidate.taskId === taskId)
    return { state: 'waiting', position: entry?.position ?? null }
  }

  /** Why this host opens no device of that platform for anyone, or null when it can. */
  refusal(platform: OpenRequest['platform']): string | null {
    if (!this.enabled()) return 'Test devices are turned off on this host. Turn them on in Settings → Test devices.'
    if (!simlockInstalled()) return 'Test devices are not set up on this host. Ask the person to set them up.'
    return this.unsupported(platform) ?? null
  }

  /**
   * Gives the thread a fresh device of its own, waiting in line while the host is full. A thread holds one device at a
   * time: asking for another platform lets the first one go.
   */
  async open(taskId: string, request: OpenRequest): Promise<Opened> {
    const refused = this.refusal(request.platform)
    if (refused) throw new Error(refused)
    if (this.opening.has(taskId)) throw new Error('This thread is already waiting for a device.')
    if (this.saving.has(taskId))
      throw new Error('This thread’s device is being saved as a starting point. Open one once that is done.')
    const existing = this.held.get(taskId)
    if (
      existing?.platform === request.platform &&
      !(request.fresh && existing.copied) &&
      (!request.model || existing.model === request.model) &&
      (!request.os || existing.os === request.os)
    )
      return { name: existing.name, platform: existing.platform }
    // Before anything is awaited, so two calls at once cannot each take a device.
    const opening: Opening = { taskId, platform: request.platform, startedAt: Date.now() }
    this.opening.set(taskId, opening)
    try {
      if (existing) await this.letGo(existing)
      return await this.take(opening, request)
    } finally {
      if (this.opening.get(taskId) === opening) this.opening.delete(taskId)
    }
  }

  private async take(opening: Opening, request: OpenRequest): Promise<Opened> {
    const { taskId } = opening
    const stopped = () => {
      if (opening.cancelled) throw new Error('Opening the test device was stopped.')
    }
    await this.host.leaveMissingCopy()
    await this.syncChoices()
    stopped()
    const token = await this.host.createToken('agent', taskId)
    const session = (this.options.newSession ?? ((name, secret) => new AgentDeviceSession(name, secret)))(
      `ramu-${createHash('sha256').update(taskId).digest('hex').slice(0, 16)}`,
      token.secret,
    )
    opening.session = session
    try {
      stopped()
      await session.connect()
      stopped()
      const start = request.fresh ? null : await this.startingPointFor(taskId, request)
      const model = start?.name
        ? undefined
        : (request.model ?? (await this.status()).defaults[request.platform] ?? undefined)
      const opened = await session.open({
        platform: request.platform,
        ...(start?.name ? { baseline: start.name } : {}),
        ...(model ? { model } : {}),
        ...(request.os && !start?.name ? { os: request.os } : {}),
      })
      const response = await this.host.request('/v1/leases')
      const leases = response.ok ? ((await response.json()) as { leases: SimlockLease[] }).leases : []
      const lease = leases.find((entry) => entry.ownerId === token.id)
      const address = opened.device_udid ?? opened.serial ?? opened.id
      if (!lease || !address) throw new Error('Simlock gave the device back before Ramu could use it. Try again.')
      stopped()
      const spec = opened.lease?.device
      const name = `${spec?.model ?? model ?? (request.platform === 'ios' ? 'iPhone' : 'Android phone')}${spec?.osVersion ? ` · ${request.platform === 'ios' ? 'iOS' : 'Android'} ${spec.osVersion}` : ''}`
      const held: Held = {
        taskId,
        platform: request.platform,
        session,
        tokenId: token.id,
        token: token.secret,
        leaseId: lease.id,
        address,
        name,
        model: spec?.model ?? model ?? null,
        os: spec?.osVersion ?? request.os ?? null,
        since: Date.now(),
        copied: !!start?.name,
        lastUse: Date.now(),
        scale: request.platform === 'ios' ? 3 : 1,
        viewerScale: null,
        points: null,
        pointsHigh: null,
        input: null,
        pid: null,
        video: null,
        warm: Promise.resolve(),
        places: new Map(),
      }
      this.measure(held)
      this.held.set(taskId, held)
      this.statusChanged()
      this.leaseDevice.set(lease.id, lease.deviceId)
      void this.findProcess(held)
      this.follow()
      return {
        name,
        platform: request.platform,
        ...(start?.name
          ? { startingPoint: 'used' as const }
          : start?.unavailable
            ? { startingPoint: start.unavailable }
            : {}),
      }
    } catch (error) {
      await session.close()
      await this.host.revokeToken(token.id)
      throw error
    }
  }

  /**
   * The saved starting point the thread's device opens from: its project's for the platform, unless the thread asked for
   * a model or system it was not saved on. One that cannot be copied now says why, and a new device opens instead.
   */
  private async startingPointFor(
    taskId: string,
    request: OpenRequest,
  ): Promise<{ name?: string; unavailable?: string } | null> {
    const project = this.options.projectOf?.(taskId)
    if (!project) return null
    const name = startingPointName(this.host.label, project, request.platform)
    const list = await this.host.baselines().catch(() => null)
    if (!list) return { unavailable: 'The starting point could not be used: Simlock did not list what is saved.' }
    const saved = list.find((entry) => entry.name === name)
    if (!saved) return null
    if ((request.model && request.model !== saved.model) || (request.os && request.os !== saved.osVersion)) return null
    if (saved.staleReason) return { unavailable: `The starting point could not be used: ${saved.staleReason}.` }
    return { name }
  }

  /**
   * Keeps the thread's device as its project's starting point, so the next thread there opens a copy instead of setting
   * the app up again. Saving gives the device back: the thread opens a copy if it needs one.
   */
  async saveStartingPoint(taskId: string): Promise<void> {
    const device = this.heldBy(taskId)
    const project = this.options.projectOf?.(taskId)
    if (!project) throw new Error('A starting point belongs to a repository. This thread is in none.')
    const tell = (text: string) => this.options.notify?.(taskId, 'lost', `From Ramu, not the person: ${text}`)
    this.saving.add(taskId)
    try {
      // Nothing uses or follows the device from here, so Simlock ending its lease is not also told as a lost device.
      this.detach(device)
      await this.host.saveBaseline(
        device.leaseId,
        startingPointName(this.host.label, project, device.platform),
        device.name,
      )
      tell(
        "the person saved the test device as this repository's starting point, which gave it back. Open a copy of it with test_device_open if you still need one.",
      )
    } catch (error) {
      tell(
        'saving the test device as a starting point failed, and the device was given back. Open another with test_device_open if you still need one.',
      )
      throw error
    } finally {
      await this.giveBack(device)
      this.saving.delete(taskId)
    }
  }

  async removeStartingPoint(projectId: string, platform: TestPlatform): Promise<void> {
    await this.host.removeBaseline(startingPointName(this.host.label, projectId, platform))
  }

  /** The starting points this Ramu saved, by project and platform. */
  async startingPoints(): Promise<TestDeviceStartingPoint[]> {
    if (!this.enabled() || !simlockInstalled()) return []
    const saved = await this.host.baselines().catch(() => [])
    return saved.flatMap((entry) => {
      const of = startingPointOf(this.host.label, entry.name)
      if (!of) return []
      return [
        {
          projectId: of.project,
          projectName: this.options.projectName?.(of.project) ?? null,
          platform: of.platform,
          name: `${entry.model} · ${of.platform === 'ios' ? 'iOS' : 'Android'} ${entry.osVersion}`,
          savedAt: Date.parse(entry.savedAt) || 0,
          ...(entry.staleReason ? { stale: entry.staleReason } : {}),
        },
      ]
    })
  }

  /** The thread's device, or a refusal naming what to do first. */
  private heldBy(taskId: string): Held {
    const device = this.held.get(taskId)
    if (!device) throw new Error('Open a test device first with test_device_open.')
    device.lastUse = Date.now()
    return device
  }

  /** A thread ended, stopped or was archived, or the person pressed Stop: its device is given back and deleted. */
  async releaseThread(taskId: string) {
    // A thread still in line withdraws its request: closing its session cancels it, and its open then fails.
    const opening = this.opening.get(taskId)
    if (opening) {
      opening.cancelled = true
      await opening.session?.close()
    }
    const device = this.held.get(taskId)
    if (device) await this.letGo(device)
  }

  /** Ends everything that uses the device, so no viewer or control stays open on one that is gone. */
  private async letGo(device: Held) {
    if (this.held.get(device.taskId) !== device) return
    this.detach(device)
    await this.giveBack(device)
  }

  private detach(device: Held) {
    this.held.delete(device.taskId)
    this.statusChanged()
    this.leaseDevice.delete(device.leaseId)
    this.options.released?.(device.taskId)
    device.video?.stop()
    device.input?.close()
  }

  private async giveBack(device: Held) {
    await device.session.close()
    await this.host.revokeToken(device.tokenId)
  }

  /** Simlock ended the lease without Ramu asking; its thread is told, since its next tap would only fail. */
  private async lost(device: Held) {
    this.options.notify?.(
      device.taskId,
      'lost',
      'From Ramu, not the person: the test device was given back and deleted. Open a new one with test_device_open if you still need it.',
    )
    await this.letGo(device)
  }

  /**
   * Follows Simlock's events while any thread holds a device, so a restarted device or a lease that ended without
   * Ramu reaches its thread as a note instead of as failing taps.
   */
  private follow() {
    if (this.events || !this.options.notify) return
    const controller = new AbortController()
    this.events = controller
    void (async () => {
      try {
        const response = await this.host.request('/v1/events/stream', { signal: controller.signal })
        if (!response.ok || !response.body) return
        const decoder = new TextDecoder()
        let buffer = ''
        const reader = response.body.getReader()
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          let end: number
          while ((end = buffer.indexOf('\n\n')) >= 0) {
            const block = buffer.slice(0, end)
            buffer = buffer.slice(end + 2)
            const data = block
              .split('\n')
              .filter((line) => line.startsWith('data:'))
              .map((line) => line.slice(5).trim())
              .join('')
            if (data) this.onEvent(data)
          }
          if (!this.held.size) break
        }
      } catch {
        // The stream ends when the daemon restarts or the last device goes; the next open follows again.
      } finally {
        if (this.events === controller) this.events = null
      }
    })()
  }

  private onEvent(data: string) {
    let event: { event?: string; payload?: { deviceId?: string; leaseId?: string; reason?: string } }
    try {
      event = JSON.parse(data) as typeof event
    } catch {
      return
    }
    const payload = event.payload ?? {}
    for (const device of this.held.values()) {
      if (
        event.event === 'device.recovered' &&
        payload.deviceId &&
        this.leaseDevice.get(device.leaseId) === payload.deviceId
      )
        this.options.notify?.(
          device.taskId,
          'restarted',
          `From Ramu, not the person: the ${device.platform === 'ios' ? 'simulator' : 'emulator'} restarted after a crash. Launch the app again before going on.`,
        )
      if ((event.event === 'lease.released' || event.event === 'lease.expired') && payload.leaseId === device.leaseId)
        void this.lost(device)
    }
  }

  /** An app file from inside the thread's workspace; anything outside it is refused before the device sees it. */
  private async inside(cwd: string, path: string) {
    if (isAbsolute(path)) throw new Error('Give the app path relative to the workspace.')
    const root = await realpath(cwd)
    const full = await realpath(resolve(root, path)).catch(() => {
      throw new Error('That app file does not exist.')
    })
    const from = relative(root, full)
    if (!from || from.startsWith('..') || isAbsolute(from)) throw new Error('The app must be inside the workspace.')
    return full
  }

  async install(taskId: string, cwd: string, path: string) {
    const device = this.heldBy(taskId)
    const full = await this.inside(cwd, path)
    if (device.platform === 'ios') {
      if (!full.endsWith('.app')) throw new Error('An iOS Simulator installs a built .app bundle.')
      await this.command(['simctl', 'install', device.address, full])
    } else {
      if (!full.endsWith('.apk')) throw new Error('An Android emulator installs an .apk file.')
      await this.command(['adb', '-s', device.address, 'install', '-r', full])
    }
    return { installed: true }
  }

  async launch(taskId: string, appId: string) {
    const device = this.heldBy(taskId)
    if (!/^[A-Za-z0-9._-]{1,200}$/.test(appId)) throw new Error('Give the bundle identifier or package name.')
    await device.session.command(['open', appId, '--relaunch'], 180_000)
    return { launched: true }
  }

  async openUrl(taskId: string, url: string) {
    const device = this.heldBy(taskId)
    if (!/^[a-z][a-z0-9+.-]*:\S{1,2000}$/i.test(url)) throw new Error('Give a full link, such as myapp://settings.')
    await device.session.command(['open', url, '--platform', device.platform], 180_000)
    return { opened: true }
  }

  /** Recent log lines for the launched app only, bounded, with known secrets removed. */
  async logs(taskId: string, appId: string, lines = 200) {
    const device = this.heldBy(taskId)
    if (!/^[A-Za-z0-9._-]{1,200}$/.test(appId)) throw new Error('Give the bundle identifier or package name.')
    const count = Math.min(Math.max(lines, 1), 500)
    let text: string
    if (device.platform === 'ios') {
      text = await this.command([
        'simctl',
        'spawn',
        device.address,
        'log',
        'show',
        '--last',
        '5m',
        '--style',
        'compact',
        '--predicate',
        `subsystem == "${appId}" OR process == "${appId.split('.').pop()}"`,
      ])
    } else {
      const pid = (await this.command(['adb', '-s', device.address, 'shell', 'pidof', appId]).catch(() => '')).trim()
      if (!pid) return { lines: '', note: 'That app is not running.' }
      text = await this.command([
        'adb',
        '-s',
        device.address,
        'logcat',
        '-d',
        '-t',
        String(count),
        `--pid=${pid.split(/\s+/)[0]}`,
      ])
    }
    return { lines: redactSecrets(text.split('\n').slice(-count).join('\n')) }
  }

  /** The device's size in points. A person's taps on live video are placed by it, and turning the device swaps it. */
  private measure(device: Held) {
    device.places.clear()
    device.warm = device.session.snapshot(true).then(
      (elements) => {
        const root = screenElement(elements)
        device.points = root?.rect.width ?? null
        device.pointsHigh = root?.rect.height ?? null
      },
      () => {},
    )
  }

  /** Turns an iOS Simulator (via Simlock) or an Android emulator/device (via adb accelerometer/rotation). */
  async rotate(taskId: string, orientation: TestDeviceOrientation) {
    const device = this.heldBy(taskId)
    try {
      return await this.turn(device, orientation)
    } finally {
      this.measure(device)
    }
  }

  private async turn(device: Held, orientation: TestDeviceOrientation) {
    if (device.platform === 'android') {
      const wmSize = await this.command(['adb', '-s', device.address, 'shell', 'wm', 'size']).catch(() => '')
      const sizeMatch = [...wmSize.matchAll(/size:\s*(\d+)x(\d+)/g)].at(-1)
      const landscapeNative = sizeMatch !== undefined && Number(sizeMatch[1]) > Number(sizeMatch[2])
      const mapped = landscapeNative ? ANDROID_LANDSCAPE_NATIVE[orientation] : orientation
      if (device.address.startsWith('emulator-')) {
        await this.command([
          'adb',
          '-s',
          device.address,
          'shell',
          'settings',
          'put',
          'system',
          'accelerometer_rotation',
          '1',
        ])
        await this.command(['adb', '-s', device.address, 'shell', 'cmd', 'window', 'user-rotation', 'free'])
        await this.command([
          'adb',
          '-s',
          device.address,
          'emu',
          'sensor',
          'set',
          'acceleration',
          ANDROID_GRAVITY[mapped],
        ])
      } else {
        await this.command([
          'adb',
          '-s',
          device.address,
          'shell',
          'cmd',
          'window',
          'user-rotation',
          'lock',
          ANDROID_ROTATION[mapped],
        ])
      }
      return { orientation }
    }
    const response = await this.host.request(
      `/v1/leases/${encodeURIComponent(device.leaseId)}/rotate`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // Simlock's HTTP API spells orientations with underscores, its CLI with hyphens.
        body: JSON.stringify({ orientation: orientation.replace(/-/g, '_') }),
      },
      device.token,
    )
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null
      throw new Error(body?.error?.message ?? 'The simulator did not turn.')
    }
    return { orientation }
  }

  /** The thread's screen as live video for Ramu's WebRTC viewers, read from Simlock with the operator token. */
  video(taskId: string): DeviceVideoFeed {
    const device = this.heldBy(taskId)
    device.video ??= new DeviceVideoFeed(
      (signal) => this.host.request(`/v1/leases/${encodeURIComponent(device.leaseId)}/stream`, { signal }),
      () => device.points,
    )
    return device.video
  }

  /** A viewer started live video: the person's taps arrive in the video's pixels, at this many per point. */
  useVideoScale(taskId: string, scale: number) {
    const device = this.held.get(taskId)
    if (device) device.viewerScale = scale
  }

  /** A full-size screenshot through Simlock: quicker and sharper than agent-device's own. */
  private async screenshot(device: Held): Promise<Buffer> {
    if (device.platform === 'android')
      return (this.options.bytes ?? simlockBytes)(['adb', '-s', device.address, 'exec-out', 'screencap', '-p'])
    const dir = await mkdtemp(join(tmpdir(), 'ramu-sim-'))
    try {
      const file = join(dir, 'screen.png')
      await this.command(['simctl', 'io', device.address, 'screenshot', '--type=png', file])
      return await readFile(file)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }

  /** A computer-use backend for the thread's device, so observe, tap, type, viewers and Take over work as they do. */
  backend(taskId: string): ComputerBackend {
    const device = () => {
      const entry = this.held.get(taskId)
      if (!entry) throw new ComputerNotRun('The test device is gone. Open a new one with test_device_open.')
      entry.lastUse = Date.now()
      return entry
    }
    const point = (x: number, y: number, scale: number) => ({
      x: Math.round(x / scale),
      y: Math.round(y / scale),
    })
    return {
      status: () => ({ available: true, computer: { id: `test-device:${taskId}`, name: this.target(taskId).name } }),
      capture: async (_target, options): Promise<ComputerCapture> => {
        const entry = device()
        let bytes = await this.screenshot(entry)
        let elements: DeviceElement[] = []
        // The elements and the picture are read apart, so a screen that changed between them (a sheet opening after a
        // tap) would list what is no longer there. They go together only when the picture was the same before and
        // after; a screen that never rests, such as a playing animation, gets its latest pair.
        for (let read = 0; !options?.forViewer && read < ELEMENT_READS; read++) {
          elements = await entry.warm.then(() => entry.session.snapshot()).catch(() => [])
          const after = await this.screenshot(entry)
          const rested = after.equals(bytes)
          bytes = after
          if (rested) break
        }
        const size = pngSize(bytes) ?? { width: 0, height: 0 }
        const root = screenElement(elements)
        if (root?.rect.width && size.width) {
          entry.points = root.rect.width
          entry.pointsHigh = root.rect.height
          entry.scale = size.width / root.rect.width
        } else if (size.width > 0 && size.height > 0 && entry.scale > 0) {
          entry.points = Math.round(size.width / entry.scale)
          entry.pointsHigh = Math.round(size.height / entry.scale)
        }
        const outline = deviceOutline(elements, entry.scale)
        if (!options?.forViewer) entry.places = new Map(elements.map(({ ref, rect }) => [refNumber(ref), rect]))
        return {
          mimeType: 'image/png',
          data: bytes.toString('base64'),
          ...size,
          scale: entry.scale,
          ...(outline.length ? { outline } : {}),
          ...(tellsLittle(outline) ? { tellsLittle: true as const } : {}),
        }
      },
      perform: async (_target: ComputerTarget, action: ComputerAction, options) => {
        const entry = device()
        // A touch screen has no pointer to follow.
        if (action.kind === 'move') return
        if (action.kind === 'action' || action.kind === 'select')
          throw new ComputerNotRun('A test device cannot do that. Tap, type, scroll or drag instead.')
        // The person taps on the picture they see: live video when it plays, otherwise the screenshot.
        const scale = options?.byPerson && entry.viewerScale ? entry.viewerScale : entry.scale
        const at = (x: number, y: number) => point(x, y, scale)
        const ref = 'ref' in action && action.ref !== undefined ? refNumber(action.ref) : null
        const place = ref === null ? undefined : entry.places.get(ref)
        if (ref !== null && !place)
          throw new ComputerNotRun('The screen was read again since that ref was given. Observe it again.')
        // agent-device answers a tap or fill with the point it touched, in the device's own points.
        const landed = ({ x, y }: { x?: unknown; y?: unknown }) => {
          if (typeof x === 'number' && typeof y === 'number') options?.landed?.({ x: x * scale, y: y * scale })
        }
        // The person's touches go straight to the device's input socket; an agent's go through agent-device.
        if (options?.byPerson && entry.points && entry.pointsHigh) {
          const handled = await this.personInput(entry, action, scale).then(
            () => true,
            () => false,
          )
          if (handled) return
        }
        if (action.kind === 'click') {
          if (ref === null && (action.x === undefined || action.y === undefined))
            throw new ComputerNotRun('Provide tap coordinates or an element ref.')
          const target = ref !== null ? { ref: `e${ref}` } : at(action.x!, action.y!)
          landed(
            action.longPressMs
              ? await entry.session.longpress(target, action.longPressMs)
              : await entry.session.press(target),
          )
        } else if (action.kind === 'type') {
          if (ref !== null) landed(await entry.session.fill(`e${ref}`, action.text))
          else await entry.session.type(action.text)
        } else if (action.kind === 'key') {
          const chord = (action.modifiers?.length ?? 0) > 0
          if (!chord && (action.key === 'Enter' || action.key === 'Return'))
            await entry.session.command(['keyboard', 'enter'])
          else if (!chord && (action.key === 'Escape' || action.key === 'Back')) await entry.session.back()
          else if (!chord && action.key === 'Home') await entry.session.home()
          else if (action.key === 'DismissKeyboard' || action.key === 'HideKeyboard')
            await entry.session.dismissKeyboard()
          else if (action.key === 'AppSwitcher') await entry.session.appSwitcher()
          else await this.pressKey(entry, action.key, action.modifiers)
        } else if (action.kind === 'scroll' && place) {
          // A swipe inside the part itself, so what is around it stays where it is.
          const swiped = (from: number, length: number, moved: number) => {
            const half = Math.min(Math.abs(moved) / scale, length * 0.8) / 2
            const middle = from + length / 2
            return [Math.round(middle + Math.sign(moved) * half), Math.round(middle - Math.sign(moved) * half)] as const
          }
          const [fromX, toX] = swiped(place.x, place.width, action.dx)
          const [fromY, toY] = swiped(place.y, place.height, action.dy)
          await entry.session.swipe({ x: fromX, y: fromY }, { x: toX, y: toY })
        } else if (action.kind === 'scroll') {
          const rawFrom = at(action.x ?? 0, action.y ?? 0)
          const rawTo = at((action.x ?? 0) - action.dx, (action.y ?? 0) - action.dy)
          const marginX = entry.points && entry.points > 40 ? Math.max(2, Math.round(entry.points * 0.04)) : 1
          const marginY =
            entry.pointsHigh && entry.pointsHigh > 40 ? Math.max(2, Math.round(entry.pointsHigh * 0.08)) : 1
          const clampEnd = (value: number, max: number | null, margin: number) => {
            if (!(max && max > 2)) return Math.max(0, value)
            const lo = Math.min(margin, Math.floor(max / 4))
            const hi = Math.max(lo, max - 1 - lo)
            return Math.max(lo, Math.min(hi, value))
          }
          const from = {
            x: entry.points ? Math.max(1, Math.min(entry.points - 1, rawFrom.x)) : Math.max(0, rawFrom.x),
            y: entry.pointsHigh ? Math.max(1, Math.min(entry.pointsHigh - 1, rawFrom.y)) : Math.max(0, rawFrom.y),
          }
          const to = {
            x: clampEnd(rawTo.x, entry.points, marginX),
            y: clampEnd(rawTo.y, entry.pointsHigh, marginY),
          }
          await entry.session.swipe(from, to)
        } else await entry.session.swipe(at(action.fromX, action.fromY), at(action.toX, action.toY))
      },
      releaseInput: () => {},
      frameInterval: () => 500,
    }
  }

  /** The lease's input socket, opened on first use. */
  private input(entry: Held): DeviceInput {
    entry.input ??= new DeviceInput(
      `${simlockUrl().replace(/^http/, 'ws')}/v1/leases/${encodeURIComponent(entry.leaseId)}/input`,
      entry.token,
    )
    return entry.input
  }

  /**
   * A keyboard key, alone or with modifiers, as a hardware keyboard sends it: a key event on Android, and a HID key on
   * the iOS Simulator's input socket, which agent-device has no command for.
   */
  private async pressKey(entry: Held, key: string, modifiers: ComputerModifier[] = []) {
    if (entry.platform === 'android') {
      const code = androidKeyCode(key)
      if (code === null) throw new ComputerNotRun(`A test device accepts ${TEST_DEVICE_KEYS}, not ${key}.`)
      const codes = [...androidModifiers(modifiers), code].map(String)
      await this.command(
        codes.length > 1
          ? ['adb', '-s', entry.address, 'shell', 'input', 'keycombination', ...codes]
          : ['adb', '-s', entry.address, 'shell', 'input', 'keyevent', ...codes],
      )
      return
    }
    const usage = hidUsage(key)
    if (usage === null) throw new ComputerNotRun(`A test device accepts ${TEST_DEVICE_KEYS}, not ${key}.`)
    await this.input(entry).key(usage, hidModifiers(modifiers))
  }

  /** Sends the person's action over the input socket, as fractions of the screen. */
  private async personInput(entry: Held, action: ComputerAction, scale: number) {
    // By the picture the person touched: the device may have turned since it was last measured.
    const shown = 'picture' in action ? action.picture : undefined
    const width = shown?.width ?? entry.points! * scale
    const height = shown?.height ?? entry.pointsHigh! * scale
    const at = (x: number, y: number) => ({ x: x / width, y: y / height })
    const input = this.input(entry)
    if (action.kind === 'click' && !action.ref && action.x !== undefined && action.y !== undefined)
      return input.tap(at(action.x, action.y), action.longPressMs)
    if (action.kind === 'drag') return input.drag(at(action.fromX, action.fromY), at(action.toX, action.toY))
    if (action.kind === 'scroll' && action.x !== undefined && action.y !== undefined)
      return input.scroll(at(action.x, action.y), action.dx / width, action.dy / height)
    const key = action.kind === 'key' && !action.modifiers?.length ? action.key : null
    const navigation = key ? deviceNavigation(entry.platform, key) : null
    if (navigation?.kind === 'button') return input.button(navigation.button)
    if (navigation?.kind === 'drag') return input.drag(navigation.from, navigation.to)
    if (key === 'Enter' || key === 'Return') return input.enter()
    throw new Error('Typed text goes through agent-device.')
  }

  /** The target shown in the viewer and the live view: the device's own name. */
  target(taskId: string): ComputerTarget {
    return { id: `test-device:${taskId}`, kind: 'display', name: this.held.get(taskId)?.name ?? 'Test device' }
  }

  /** Which platforms are ready, for the host list in Continue on another host. */
  async readyPlatforms(): Promise<TestPlatform[]> {
    if (!this.enabled() || !simlockInstalled()) return []
    const { ios, android } = await this.readiness()
    return [...(ios.ready ? (['ios'] as const) : []), ...(android.ready ? (['android'] as const) : [])]
  }
}
