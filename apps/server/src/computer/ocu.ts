import { execFile, execFileSync, spawn } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { ResultSchema } from '@modelcontextprotocol/sdk/types.js'
import {
  ComputerNotRun,
  type ComputerAction,
  type ComputerBackend,
  type ComputerCapture,
  type ComputerModifier,
  type ComputerRuntimeStatus,
  type ComputerTarget,
  type ComputerWindow,
} from '@ramu/shared/computerBridge'
import { MAX_COMPUTER_TREE_TEXT } from '@ramu/shared/computerBridge'
import { ensureToolsOnPath, findExecutable } from '../providers/providerBinaries'

/** The part of an MCP client this backend uses, so a fake can stand in for the native process in tests. */
export interface OcuClient {
  callTool(request: { name: string; arguments: Record<string, unknown> }): Promise<unknown>
  close(): Promise<void>
  /** Whether the helper still answers at all, asked after a call that never came back. */
  alive?(): Promise<boolean>
  /**
   * Tells Locked Use that the Mac is unlocked, when it is, and resolves with whether it is ready for the next lock. It
   * opens no app, sends no input and never unlocks anything; on a locked Mac it does nothing.
   */
  noticeUnlock?(): Promise<boolean>
  /** Set by the backend: the helper went away, so the next call starts a new one instead of failing on this one. */
  onclose?: () => void
}

/** Tools that only read, so one that failed because the helper had just gone away can run again on a new one. */
const READ_ONLY_TOOLS = new Set(['list_apps', 'list_windows', 'get_app_state'])
/**
 * Locked Use belongs to one connection at a time. Another app running its own Open Computer Use (an agent tool's MCP
 * server, say) can hold it, and Open Computer Use's own words do not say so.
 */
export function explained(message: string): string {
  if (/locked use belongs to another connection/i.test(message))
    return 'Another app on this Mac is using Open Computer Use behind the lock screen (for example another agent tool). Quit it or remove its Open Computer Use server, then unlock the Mac once.'
  // Its own words for the login window (Fast User Switching, or the lock screen's account list) on the screen.
  if (/no completed gui session|cannot operate a login, switched-user/i.test(message))
    return 'This Mac is showing its login window, so its apps cannot be used from Ramu. macOS lets only system software, such as Screen Sharing, sign in there. Sign in at the Mac or with Screen Sharing, then try again.'
  if (/could not observe a protected gui session becoming unlocked/i.test(message))
    return 'Unlock this Mac once. Working behind the lock screen could not start this time, and Open Computer Use waits for a normal unlock before it tries again. Ramu notices the unlock by itself, so it continues through later locks.'
  if (LOCKED_USE_STOPPED.test(message))
    return 'Unlock this Mac once. Working behind the lock screen stopped, for example because the mouse or keyboard was used, and it can only begin again after a normal unlock. Ramu notices the unlock by itself, so it continues through later locks.'
  return message
}

const LOCKED_USE_STOPPED =
  /locked use (is unavailable|stopped)|no active locked use lease|locked use lease is no longer active/i
/** Locked Use refuses everything until it has seen a normal unlock. */
const waitsForUnlock = (message: string) =>
  LOCKED_USE_STOPPED.test(message) || /could not observe a protected gui session/i.test(message)

/** The first Locked Use components that can watch for the person's own input while Karabiner-Elements holds a keyboard. */
const KARABINER_FIX = '1.1.5'

const older = (version: string, than: string) => version.localeCompare(than, 'en', { numeric: true }) < 0

/**
 * Why Locked Use cannot start beside Karabiner-Elements, or null. Its installed components are updated separately from
 * the app, so an old one stays after Open Computer Use itself was updated.
 */
export async function karabinerConflict(
  installedComponents: string | null,
  running: () => Promise<boolean> = () =>
    new Promise((resolve) =>
      execFile('/usr/bin/pgrep', ['-f', 'Karabiner-Core-Service|karabiner_grabber'], { timeout: 5000 }, (error) =>
        resolve(!error),
      ),
    ),
): Promise<string | null> {
  if (!installedComponents || !older(installedComponents, KARABINER_FIX) || !(await running())) return null
  return 'Karabiner-Elements is running, and the installed lock screen components are too old to work beside it. Quit Karabiner-Elements, or unlock this Mac and turn “Keep working while the screen is locked” off and on again to update them.'
}

/** Enough of the tree for a viewer frame to find the page's scroll area; the agent's observations keep the full tree. */
const VIEWER_TREE_NODES = 120
const closedConnection = (error: unknown) => /connection closed|not connected/i.test(String(error))
const timedOut = (error: unknown) => /request timed out/i.test(String(error))
/** The helper lost its own connection to a part of itself: it answers, but every read fails until it is replaced. */
const brokenHelper = (message: string) => /NSPOSIXErrorDomain|broken pipe/i.test(message)
const windowGone = (error: unknown) =>
  /window_id \d+ (is gone|is not a window of|of .+ has no accessibility window)/i.test(String(error))

interface ToolResult {
  isError?: boolean
  content?: { type: string; text?: string; data?: string; mimeType?: string }[]
}

const XDOTOOL_KEYS: Record<string, string> = {
  Enter: 'Return',
  Return: 'Return',
  Backspace: 'BackSpace',
  Escape: 'Escape',
  Tab: 'Tab',
  Delete: 'Delete',
  Home: 'Home',
  End: 'End',
  PageUp: 'Page_Up',
  PageDown: 'Page_Down',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Space: 'space',
  ' ': 'space',
}
const XDOTOOL_MODIFIERS: Record<ComputerModifier, string> = {
  Alt: 'alt',
  Control: 'ctrl',
  Meta: 'super',
  Shift: 'shift',
}

/** Ramu's key and modifiers in the xdotool syntax `press_key` takes. */
export function ocuKey(key: string, modifiers: ComputerModifier[] = []): string {
  return [...modifiers.map((modifier) => XDOTOOL_MODIFIERS[modifier]), XDOTOOL_KEYS[key] ?? key].join('+')
}

// Key names `press_key` accepts for punctuation: keypad keys and shifted digits.
const KEYSYMS: Record<string, string> = {
  '*': 'KP_Multiply',
  '+': 'KP_Add',
  '-': 'KP_Subtract',
  '/': 'KP_Divide',
  '=': 'KP_Equal',
  '.': 'KP_Decimal',
  '(': 'shift+9',
  ')': 'shift+0',
  '%': 'shift+5',
  '!': 'shift+1',
  '@': 'shift+2',
  '#': 'shift+3',
  $: 'shift+4',
  '^': 'shift+6',
  '&': 'shift+7',
  ' ': 'space',
  '\n': 'Return',
  '\t': 'Tab',
}

/** Keys that type `text` one character at a time, for apps with no editable text field (a calculator, a game). */
export function typingKeys(text: string): string[] | null {
  const keys: string[] = []
  for (const char of text) {
    const key =
      KEYSYMS[char] ?? (/^[a-z0-9]$/.test(char) ? char : /^[A-Z]$/.test(char) ? `shift+${char.toLowerCase()}` : null)
    if (!key) return null
    keys.push(key)
  }
  return keys
}

/** Element numbers of scroll areas in an app-state tree: lines like `4 scroll area ID: StandardResultView, …`. */
export function scrollAreas(tree: string): string[] {
  return tree
    .split('\n')
    .map((line) => /^\s*(\d+) scroll area\b/.exec(line)?.[1])
    .filter((index): index is string => !!index)
}

export function parseApps(text: string): string[] {
  return text
    .split('\n')
    .map((line) => /^(.+?) — [\w.-]+(?: \[|$)/.exec(line.trim())?.[1])
    .filter((name): name is string => !!name)
}

export function parseWindows(text: string): ComputerWindow[] {
  let windows: unknown
  try {
    windows = (JSON.parse(text) as { windows?: unknown }).windows
  } catch {
    return []
  }
  if (!Array.isArray(windows)) return []
  return (windows as Record<string, unknown>[]).flatMap((entry) =>
    typeof entry.window_id === 'number'
      ? [
          {
            id: entry.window_id,
            title: typeof entry.title === 'string' ? entry.title.slice(0, 200) : '',
            ...(entry.focused === true ? { front: true as const } : {}),
            ...(entry.minimized === true ? { minimized: true as const } : {}),
          },
        ]
      : [],
  )
}

export function pngSize(bytes: Buffer): { width: number; height: number } {
  if (bytes.length < 24 || bytes.toString('latin1', 1, 4) !== 'PNG')
    throw new Error('The app screenshot was not an image.')
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

/** The release Ramu installs and has been checked against. */
export const OCU_VERSION = '1.1.7'
/** Earlier releases Ramu installed that still work with it, so nothing stops until the person updates. */
const USABLE_OCU_VERSIONS = ['1.1.2']

export const ocuToolsDir = () => process.env.RAMU_TOOLS_DIR ?? join(homedir(), '.ramu/tools')
const managedDir = (version: string) => join(ocuToolsDir(), `ocu-${version}`)
const managedOcu = (version: string) => {
  const path = findExecutable(join(managedDir(version), 'node_modules/.bin/ocu'))
  return path && versionOf(path) === version ? path : null
}

type Exec = (file: string, args: string[]) => Promise<string>
const execute: Exec = (file, args) =>
  new Promise((resolve, reject) =>
    execFile(file, args, { timeout: 300_000, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' }, (error, stdout, stderr) =>
      error ? reject(new Error(stderr.trim() || error.message)) : resolve(stdout),
    ),
  )

/** Installs the pinned release under Ramu's own tools folder, never globally and never as an unpinned latest. */
export async function installOcu(exec: Exec = execute, npm?: string | null): Promise<string> {
  if (process.platform !== 'darwin') throw new Error('App-scoped computer use currently supports macOS.')
  // npm is looked for once the person's tools are on PATH, so one only their shell knows of is found too.
  await ensureToolsOnPath()
  if (npm === undefined) npm = findExecutable('npm')
  if (!npm) throw new Error('Install Node.js (npm) first, then try again.')
  const dir = managedDir(OCU_VERSION)
  await exec(npm, ['install', '--prefix', dir, '--no-audit', '--no-fund', `open-computer-use@${OCU_VERSION}`])
  const installed = join(dir, 'node_modules/.bin/ocu')
  const version = (await exec(installed, ['--version'])).trim()
  if (version !== OCU_VERSION) throw new Error(`Installed Open Computer Use ${version}, expected ${OCU_VERSION}.`)
  versions.clear()
  return version
}

const versions = new Map<string, string | null>()

/** The version a copy reports, remembered per path: an old copy has a different tool set and must not be used. */
function versionOf(path: string): string | null {
  if (!versions.has(path)) {
    try {
      versions.set(path, execFileSync(path, ['--version'], { timeout: 8000, encoding: 'utf8' }).trim())
    } catch {
      versions.set(path, null)
    }
  }
  return versions.get(path) ?? null
}

/**
 * Ramu's own pinned install first; any other copy only when it is exactly the release Ramu was checked against. Failing
 * those, the usable release Ramu installed before.
 */
export function ocuExecutable(): string | null {
  const configured = process.env.RAMU_OCU_PATH
  if (configured) {
    const path = findExecutable(configured)
    return path && versionOf(path) === OCU_VERSION ? path : null
  }
  const pinned = managedOcu(OCU_VERSION)
  if (pinned) return pinned
  const others = [
    findExecutable('ocu'),
    findExecutable('open-computer-use'),
    findExecutable('/opt/homebrew/bin/ocu'),
    findExecutable('/usr/local/bin/ocu'),
  ]
  return (
    others.find((path): path is string => !!path && versionOf(path) === OCU_VERSION) ??
    USABLE_OCU_VERSIONS.map(managedOcu).find((path) => !!path) ??
    null
  )
}

/** The folders Ramu may have installed a release into, the pinned one first and then the newest. */
function managedRoots(): string[] {
  let names: string[] = []
  try {
    names = readdirSync(ocuToolsDir()).filter((name) => /^ocu-\d+\.\d+\.\d+$/.test(name))
  } catch {}
  names.sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
  return [...new Set([managedDir(OCU_VERSION), ...names.map((name) => join(ocuToolsDir(), name)), ocuToolsDir()])]
}

/** Reports the actual managed installation, including an old release that cannot run with this Ramu. */
export function ocuUpdateStatus(): {
  installedVersion: string | null
  supportedVersion: string
  updateAvailable: boolean
  managed: boolean
} {
  let installedVersion: string | null = null
  for (const root of managedRoots()) {
    try {
      const value = JSON.parse(readFileSync(join(root, 'node_modules/open-computer-use/package.json'), 'utf8')).version
      if (typeof value === 'string') {
        installedVersion = value
        break
      }
    } catch {}
  }
  return {
    installedVersion,
    supportedVersion: OCU_VERSION,
    updateAvailable: !!installedVersion && installedVersion !== OCU_VERSION && !process.env.RAMU_OCU_PATH,
    managed: !process.env.RAMU_OCU_PATH,
  }
}

/** Read the runtime's own permissions without opening its onboarding UI. */
export async function ocuPermissions(
  executable: string | null = ocuExecutable(),
  read: (file: string, args: string[]) => Promise<string> = (file, args) =>
    new Promise((resolve, reject) => {
      execFile(file, args, { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024 }, (error, stdout) =>
        error ? reject(error) : resolve(stdout),
      )
    }),
): Promise<{ allGranted: boolean; accessibilityTrusted: boolean; screenCaptureGranted: boolean } | null> {
  if (!executable || process.platform !== 'darwin') return null
  try {
    const raw = JSON.parse(await read(executable, ['doctor', '--json']))
    if (
      typeof raw.accessibilityTrusted !== 'boolean' ||
      typeof raw.screenCaptureGranted !== 'boolean' ||
      typeof raw.allGranted !== 'boolean'
    )
      return null
    return {
      allGranted: raw.allGranted && raw.accessibilityTrusted && raw.screenCaptureGranted,
      accessibilityTrusted: raw.accessibilityTrusted,
      screenCaptureGranted: raw.screenCaptureGranted,
    }
  } catch {
    return null
  }
}

/** Starts OCU's own macOS doctor/onboarding UI. Never changes TCC grants itself. */
export async function setupOcu(
  executable: string | null = ocuExecutable(),
  start: (file: string, args: string[]) => Promise<void> = (file, args) =>
    new Promise((resolve, reject) => {
      const child = spawn(file, args, { stdio: 'ignore', detached: true })
      child.once('error', () =>
        reject(new Error('Open Computer Use setup could not start. Try Set up permissions again.')),
      )
      child.once('spawn', () => {
        child.unref()
        resolve()
      })
    }),
): Promise<void> {
  if (process.platform !== 'darwin') throw new Error('App-scoped computer use currently supports macOS.')
  if (!executable) throw new Error('Install Open Computer Use first.')
  await start(executable, ['doctor'])
}

/** Open Computer Use's own Locked Use status, which changes nothing. */
const lockedUseStatus = (executable: string) =>
  new Promise<{ enabled?: unknown; installedPluginVersion?: unknown }>((resolve) =>
    execFile(executable, ['locked-use', 'status', '--json'], { timeout: 20_000 }, (error, stdout) => {
      try {
        resolve(error ? {} : (JSON.parse(stdout) as object))
      } catch {
        resolve({})
      }
    }),
  )
const lockedUseEnabled = async (executable: string) => (await lockedUseStatus(executable)).enabled === true
const lockedUseProblem = async (executable: string) => {
  const version = (await lockedUseStatus(executable)).installedPluginVersion
  return karabinerConflict(typeof version === 'string' ? version : null)
}

/** How often to look for the unlock that Locked Use waits for; asking costs one small local message. */
const UNLOCK_CHECK_MS = 5000
const ALIVE_TIMEOUT_MS = 10_000

/**
 * Open Computer Use (MIT): acts on one named app through the Accessibility tree and posts input to that app, so the
 * person's own cursor and focus stay theirs. Coordinates are pixels of the app screenshot that capture returns.
 */
export class OcuBackend implements ComputerBackend {
  private client: Promise<OcuClient> | null = null
  constructor(
    private readonly executable: () => string | null = ocuExecutable,
    private readonly connect: (executable: string, globalPointer: boolean) => Promise<OcuClient> = async (
      command,
      globalPointer,
    ) => {
      const client = new Client({ name: 'ramu-computer', version: '0.1.0' }, { capabilities: {} })
      await client.connect(
        new StdioClientTransport({
          command,
          args: ['mcp'],
          stderr: 'ignore',
          // Window moves and text selection need the real pointer. Open Computer Use only does that when told to.
          env: {
            ...(process.env as Record<string, string>),
            ...(globalPointer ? { OPEN_COMPUTER_USE_ALLOW_GLOBAL_POINTER_FALLBACKS: '1' } : {}),
          },
        }),
        { timeout: 30_000 },
      )
      return Object.assign(client as unknown as OcuClient, {
        alive: () =>
          client.ping({ timeout: ALIVE_TIMEOUT_MS }).then(
            () => true,
            () => false,
          ),
        noticeUnlock: async () => {
          const reply = await client.request({ method: 'ocu/locked-use/ready', params: {} }, ResultSchema, {
            timeout: 30_000,
          })
          return reply.passed === true
        },
      })
    },
    /** Whether drags may use the person's real pointer (off by default). Read each time, so a change applies at once. */
    private readonly globalPointer: () => boolean = () => false,
    /** Whether Locked Use is on, so a helper is kept running to see the next unlock. */
    private readonly lockedUseOn: (executable: string) => Promise<boolean> = lockedUseEnabled,
    private readonly holdCheckMs = 60_000,
    /** Why Locked Use cannot work on this Mac right now, when Ramu can tell. */
    private readonly lockedUseBlocked: (executable: string) => Promise<string | null> = lockedUseProblem,
    private readonly unlockCheckMs = UNLOCK_CHECK_MS,
  ) {}

  private holding: ReturnType<typeof setTimeout> | null = null
  /** Locked Use refused until a normal unlock, so that unlock is looked for more often. */
  private awaitingUnlock = false

  /**
   * With Locked Use on, keeps a helper running from now on, starting another when one exits, and tells it about normal
   * unlocks. Once stopped, Locked Use refuses to work behind the lock screen until a request reaches it while the Mac is
   * unlocked; without this, a person who unlocks and locks again between two tasks would still find it refused.
   */
  warm(): void {
    if (this.holding || process.platform !== 'darwin') return
    this.checkLater(0)
  }

  private checkLater(ms: number): void {
    if (this.holding) clearTimeout(this.holding)
    this.holding = setTimeout(() => void this.check(), ms)
    this.holding.unref?.()
  }

  private async check(): Promise<void> {
    const timer = this.holding
    const path = this.executable()
    if (path && (this.client || (await this.lockedUseOn(path).catch(() => false)))) {
      const client = await this.session().catch(() => null)
      try {
        if (await client?.noticeUnlock?.()) this.awaitingUnlock = false
      } catch (error) {
        // The process that starts the helper can outlive the helper itself; this is how that is noticed.
        if (client && closedConnection(error)) await this.forget(client)
      }
    }
    // Closed, or already asked to look again sooner, while this one ran.
    if (this.holding !== timer || !timer) return
    this.checkLater(this.awaitingUnlock ? this.unlockCheckMs : this.holdCheckMs)
  }

  /** Drops a helper that is gone or stuck; the next call starts another. */
  private async forget(client: OcuClient): Promise<void> {
    if (this.client && (await this.client.catch(() => null)) === client) this.client = null
    this.selected.clear()
    await client.close().catch(() => {})
  }

  private async refusal(message: string): Promise<string> {
    if (!waitsForUnlock(message)) return explained(message)
    this.awaitingUnlock = true
    if (this.holding) this.checkLater(this.unlockCheckMs)
    const path = this.executable()
    return (path && (await this.lockedUseBlocked(path).catch(() => null))) || explained(message)
  }

  private connectedWithPointer = false

  status(): ComputerRuntimeStatus {
    if (process.platform !== 'darwin')
      return { available: false, reason: 'unsupported', detail: 'App-scoped computer use currently supports macOS.' }
    if (!this.executable())
      return {
        available: false,
        reason: 'not-installed',
        detail: 'Install Open Computer Use to let agents use one app in the background.',
      }
    return { available: true, computer: { id: 'local', name: 'This computer' } }
  }

  private async session(): Promise<OcuClient> {
    const path = this.executable()
    if (!path) throw new Error('Open Computer Use is not installed.')
    const pointer = this.globalPointer()
    if (this.client && pointer !== this.connectedWithPointer) {
      // The setting changed: the helper reads it only at start, so start a new one.
      const previous = await this.client.catch(() => null)
      this.client = null
      await previous?.close().catch(() => {})
    }
    this.connectedWithPointer = pointer
    if (!this.client) {
      const pending: Promise<OcuClient> = this.connect(path, pointer).then(
        (client) => {
          // Open Computer Use can exit between calls (a Locked Use session ending, a crash); forget it at once.
          const before = client.onclose
          client.onclose = () => {
            before?.()
            if (this.client === pending) this.client = null
            this.selected.clear()
          }
          return client
        },
        (error) => {
          if (this.client === pending) this.client = null
          throw error
        },
      )
      this.client = pending
    }
    return this.client
  }

  private async call(name: string, args: Record<string, unknown>, retry = true): Promise<ToolResult> {
    const client = await this.session()
    const again = retry && READ_ONLY_TOOLS.has(name)
    let result: ToolResult
    try {
      result = (await client.callTool({ name, arguments: args })) as ToolResult
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      // Only a helper that is really gone or stuck is replaced. Closing a live one for an ordinary refusal would end its
      // Locked Use session.
      const lost =
        closedConnection(error) ||
        (timedOut(error) && !!client.alive && !(await client.alive())) ||
        (again && brokenHelper(message))
      if (!lost) throw new Error(await this.refusal(message), { cause: error })
      await this.forget(client)
      // Input is never sent twice: it may have run. A read can simply be asked again of a fresh helper.
      if (again) return this.call(name, args, false)
      throw new Error(await this.refusal(message), { cause: error })
    }
    if (result.isError) {
      const message = result.content?.find((part) => part.type === 'text')?.text ?? `${name} failed`
      if (again && brokenHelper(message)) {
        await this.forget(client)
        return this.call(name, args, false)
      }
      throw new Error(await this.refusal(message))
    }
    return result
  }

  /**
   * An action on the window the agent chose. Open Computer Use refuses, before sending anything, input it cannot be sure
   * reaches that window, and names the method that addresses the window itself; that one is used then.
   */
  private async callInWindow(
    target: ComputerTarget,
    name: 'click' | 'type_text' | 'press_key',
    args: Record<string, unknown>,
  ): Promise<ToolResult> {
    try {
      return await this.call(name, args)
    } catch (error) {
      const method = target.window === undefined ? null : /use (click|key)_method '(sky_\w+)'/i.exec(String(error))
      if (!method) throw error
      return this.call(name, { ...args, [`${method[1]!.toLowerCase()}_method`]: method[2] })
    }
  }

  async apps(): Promise<string[]> {
    const result = await this.call('list_apps', {})
    return parseApps(result.content?.find((part) => part.type === 'text')?.text ?? '')
  }

  private trees = new Map<string, string[]>()

  /** The window Open Computer Use reads and acts on for each app; it is shared by every thread using that app. */
  private selected = new Map<string, number | undefined>()

  async capture(target: ComputerTarget, options?: { forViewer?: boolean }): Promise<ComputerCapture> {
    const read = async (window: number | undefined) => {
      const result = await this.call('get_app_state', {
        app: target.name,
        // A person watching needs the picture, not the app's full accessibility tree, which is most of its cost.
        ...(options?.forViewer ? { max_tree_nodes: VIEWER_TREE_NODES } : {}),
        ...(window !== undefined ? { window_id: window } : {}),
      })
      this.selected.set(target.name, window)
      return result
    }
    let window = target.window
    let result: ToolResult
    try {
      result = await read(window)
    } catch (error) {
      if (window === undefined || !windowGone(error)) throw error
      // The chosen window was closed: show the app as it is now.
      window = undefined
      result = await read(undefined)
    }
    const capture = this.snapshot(target, result)
    if (!capture) throw new Error(`${target.name} has no window to show.`)
    const windows = options?.forViewer ? [] : await this.windows(target.name)
    return {
      ...capture,
      ...(window !== undefined ? { window } : {}),
      ...(windows.length > 1 ? { windows } : {}),
    }
  }

  /** The app's windows, or none when this release cannot list them: the picture is worth having without them. */
  private async windows(app: string): Promise<ComputerWindow[]> {
    try {
      const result = await this.call('list_windows', { app })
      return parseWindows(result.content?.find((part) => part.type === 'text')?.text ?? '')
    } catch {
      return []
    }
  }

  /** Another thread's look at the same app, or a new helper, may have left Open Computer Use on a different window. */
  private async select(target: ComputerTarget): Promise<void> {
    if (this.selected.get(target.name) === target.window) return
    const { window } = await this.capture(target, { forViewer: true })
    if (window !== target.window)
      throw new ComputerNotRun('The chosen window was closed, so the action did not run. Observe the app again.')
  }

  /** The app as a tool result shows it: Open Computer Use answers every action with the app's refreshed state. */
  private snapshot(target: ComputerTarget, result: ToolResult): ComputerCapture | undefined {
    const tree = result.content?.find((part) => part.type === 'text')?.text ?? ''
    const areas = scrollAreas(tree)
    if (areas.length || !this.trees.has(target.name)) this.trees.set(target.name, areas)
    const image = result.content?.find((part) => part.type === 'image' && part.data)
    if (!image?.data) return undefined
    const { width, height } = pngSize(Buffer.from(image.data, 'base64'))
    return {
      mimeType: 'image/png',
      data: image.data,
      width,
      height,
      scale: 1,
      ...(tree.trim() ? { text: tree.slice(0, MAX_COMPUTER_TREE_TEXT) } : {}),
    }
  }

  /** Resolves with the app as the action left it, so a viewer sees the result without waiting for another capture. */
  async perform(target: ComputerTarget, action: ComputerAction): Promise<ComputerCapture | undefined> {
    const result = await this.act(target, action)
    return result && this.snapshot(target, result)
  }

  private async act(target: ComputerTarget, action: ComputerAction): Promise<ToolResult | undefined> {
    const app = target.name
    if (action.kind !== 'move') await this.select(target)
    switch (action.kind) {
      case 'click':
        if (action.x === undefined || action.y === undefined)
          throw new ComputerNotRun('Click coordinates are required for an app target.')
        return this.callInWindow(target, 'click', {
          app,
          x: action.x,
          y: action.y,
          ...(action.button ? { mouse_button: action.button } : {}),
          ...(action.clickCount ? { click_count: action.clickCount } : {}),
        })
      case 'type':
        try {
          return await this.callInWindow(target, 'type_text', { app, text: action.text })
        } catch (error) {
          // No focused text field: press the keys instead when every character has one.
          const keys = /focused editable|text entry/i.test(String(error)) ? typingKeys(action.text) : null
          if (!keys) throw error
          let last: ToolResult | undefined
          for (const key of keys) last = await this.callInWindow(target, 'press_key', { app, key })
          return last
        }
      case 'key':
        return this.callInWindow(target, 'press_key', { app, key: ocuKey(action.key, action.modifiers) })
      // Open Computer Use posts into the app without moving the person's pointer, so there is nothing to follow.
      case 'move':
        return undefined
      case 'drag':
        if (target.window !== undefined)
          throw new ComputerNotRun(
            'A drag works only in the app’s front window. Observe with window 0 to go back to it, then drag.',
          )
        return this.call('drag', {
          app,
          from_x: action.fromX,
          from_y: action.fromY,
          to_x: action.toX,
          to_y: action.toY,
        })
      case 'scroll': {
        // Scroll the app's own scroll area, in either direction, when the last observation showed one.
        const area = this.trees.get(app)?.[0]
        const vertical = Math.abs(action.dy) >= Math.abs(action.dx)
        const amount = Math.max(0.25, Math.min(10, Math.abs(vertical ? action.dy : action.dx) / 600))
        const direction = vertical ? (action.dy > 0 ? 'down' : 'up') : action.dx > 0 ? 'right' : 'left'
        if (area) {
          try {
            return await this.call('scroll', { app, element_index: area, direction, pages: amount })
          } catch (error) {
            if (!vertical) throw error
          }
        }
        if (!vertical) throw new Error('Horizontal scrolling needs a scroll area in the app.')
        const times = Math.max(1, Math.min(10, Math.round(Math.abs(action.dy) / 300)))
        let last: ToolResult | undefined
        for (let i = 0; i < times; i++)
          last = await this.callInWindow(target, 'press_key', {
            app,
            key: action.dy > 0 ? 'Page_Down' : 'Page_Up',
          })
        return last
      }
    }
  }

  releaseInput(): void {
    // Each action is a complete press and release, so nothing is held between calls.
  }

  async close(): Promise<void> {
    if (this.holding) clearTimeout(this.holding)
    this.holding = null
    const client = await this.client?.catch(() => null)
    this.client = null
    await client?.close().catch(() => {})
  }
}
