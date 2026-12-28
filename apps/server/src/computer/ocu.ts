import { execFile, execFileSync, spawn } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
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
  type ComputerPerformOptions,
  type ComputerRuntimeStatus,
  type ComputerSearch,
  type ComputerTarget,
  type ComputerWindow,
} from '@ramu/shared/computerBridge'
import type { OutlineNode } from '@ramu/shared/screenOutline'
import { holdsFocus, otherActions, parseAppTree, relocate, SECRET, tellsEnough, type AppTree } from './appTree'
import { inDesktopSession, outsideDesktopSession } from './desktopSession'
import { ensureToolsOnPath, findExecutable } from '../providers/providerBinaries'

/** The part of an MCP client this backend uses, so a fake can stand in for the native process in tests. */
export interface OcuTool {
  name: string
  inputSchema?: { properties?: Record<string, unknown>; required?: string[] }
}

/** Why a release's tools cannot take a call with these arguments, or null when they can. */
export function unfit(tools: OcuTool[], name: string, args: string[]): string | null {
  const tool = tools.find((entry) => entry.name === name)
  if (!tool) return `it no longer has the ${name} tool`
  const missing = args.find((arg) => !(arg in (tool.inputSchema?.properties ?? {})))
  if (missing) return `its ${name} tool no longer takes ${missing}`
  const added = (tool.inputSchema?.required ?? []).find((arg) => !args.includes(arg))
  return added ? `its ${name} tool now needs ${added}` : null
}

export interface OcuClient {
  callTool(request: { name: string; arguments: Record<string, unknown> }): Promise<unknown>
  close(): Promise<void>
  /** What this release can do, for what only some of them have. */
  listTools?(): Promise<{ tools: OcuTool[] }>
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
const READ_ONLY_TOOLS = new Set(['list_apps', 'list_windows', 'get_app_state', 'query'])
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

const pictureOf = (result: ToolResult) => result.content?.find((part) => part.type === 'image' && part.data)?.data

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

const WEB_PAGE = /^\s*\d+ HTML content\b/

/**
 * Element numbers of scroll areas in an app-state tree: lines like `4 scroll area ID: StandardResultView, …`. The one
 * holding a web page comes first, since a browser's own toolbar is a scroll area too.
 */
export function scrollAreas(tree: string): string[] {
  const lines = tree.split('\n')
  const found = lines.flatMap((line, at) => {
    const index = /^\s*(\d+) scroll area\b/.exec(line)?.[1]
    return index ? [{ index, page: WEB_PAGE.test(lines[at + 1] ?? '') }] : []
  })
  return [...found.filter((area) => area.page), ...found.filter((area) => !area.page)].map((area) => area.index)
}

/**
 * The background method refused before sending anything, so the same input may go the ordinary way: no window to address,
 * a hidden app, a button it cannot press, or a macOS or release without it.
 */
const backgroundRefused = (error: unknown) =>
  /method 'sky_\w+' (requires|is unavailable|is not supported|only supports|supports click_count)|sky_\w+ target (app is hidden|window no longer)/i.test(
    String(error),
  )

/** What Open Computer Use says when it refused an element before sending it anything. */
const NOTHING_SENT =
  /nothing was sent|unknown element_index|has no (clickable frame|backing accessibility object|readable accessibility text)|cannot set a value for an element|is not a valid secondary action|select_text (could not find|found \d+ matches)|does not support setting an accessibility text range/i

/** It could not read again which control this is, which it needs before each action. */
const UNCONFIRMED = /no longer has the identity .* or could not be checked/i
/** The controls that happens to, such as TextEdit's own text, and what its search calls them. */
const TEXT_ROLES: Record<string, string> = {
  'text entry area': 'AXTextArea',
  'text field': 'AXTextField',
  'search text field': 'AXTextField',
  'combo box': 'AXComboBox',
}

/** Numbers from a search start here. They outlive later reads for two minutes, and are checked before each use. */
const SEARCHED = 1_000_000
const SEARCH_EXPIRED = /query index \d+ (has expired|belongs to)/i
/** The most elements one search looks through. */
const SEARCH_NODES = 5000

/** A scroll in pixels as the direction and pages Open Computer Use takes. */
function scrolling({ dx, dy }: { dx: number; dy: number }) {
  const vertical = Math.abs(dy) >= Math.abs(dx)
  return {
    vertical,
    direction: vertical ? (dy > 0 ? 'down' : 'up') : dx > 0 ? 'right' : 'left',
    pages: Math.max(0.25, Math.min(10, Math.abs(vertical ? dy : dx) / 600)),
  }
}

/** What a search found, as outline lines. What a field holds stays out: only the outline knows which are passwords. */
export function parseSearch(text: string): ComputerSearch {
  const { matches, truncated } = JSON.parse(text) as { matches?: unknown; truncated?: unknown }
  const word = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, 500) : '')
  const nodes = (Array.isArray(matches) ? (matches as Record<string, unknown>[]) : []).flatMap((entry) => {
    if (typeof entry.index !== 'number') return []
    const role =
      word(entry.role)
        .replace(/^AX/, '')
        .replace(/(?<=[a-z])(?=[A-Z])/g, ' ')
        .toLowerCase() || 'group'
    const value = /field|area|combo/.test(role) ? '' : word(entry.value)
    const name = word(entry.title) || (role === 'static text' ? value : '') || word(entry.identifier)
    const actions = otherActions(Array.isArray(entry.actions) ? entry.actions.map(word) : [])
    const node: OutlineNode = {
      depth: 0,
      role: role === 'static text' ? 'text' : role,
      ref: entry.index,
      ...(name ? { name } : {}),
      ...(value && value !== name ? { value } : {}),
      ...(actions.length ? { actions } : {}),
    }
    return [node]
  })
  return { nodes, ...(truncated === true ? { cut: true as const } : {}) }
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

/** The release Ramu was checked against. It installs this one first, then updates it by itself (see ocuUpdates.ts). */
export const OCU_VERSION = '1.1.7'
/** The oldest release that still works with this Ramu, so nothing stops until a newer one is in place. */
const OLDEST_OCU_VERSION = '1.1.2'

const major = (version: string) => version.split('.')[0]
/** A release this Ramu can drive: the same major version, and not too old. */
export const supportedOcu = (version: string) =>
  /^\d+\.\d+\.\d+$/.test(version) && major(version) === major(OCU_VERSION) && !older(version, OLDEST_OCU_VERSION)

export const ocuToolsDir = () => process.env.RAMU_TOOLS_DIR ?? join(homedir(), '.ramu/tools')
export const managedDir = (version: string) => join(ocuToolsDir(), `ocu-${version}`)
const OCU_BIN = 'node_modules/.bin/ocu'
/** The copy of `version` Ramu installed, when it is there and starts. */
export const managedOcu = (version: string) => {
  const path = findExecutable(join(managedDir(version), OCU_BIN))
  return path && versionOf(path) === version ? path : null
}

/** Which installed release Ramu runs, and the one it replaced. Kept beside them, so it always matches what is there. */
export interface ActiveOcu {
  version: string
  previous?: string
}
const activeFile = () => join(ocuToolsDir(), 'ocu-active.json')

export function activeOcu(): ActiveOcu | null {
  try {
    const { version, previous } = JSON.parse(readFileSync(activeFile(), 'utf8')) as Record<string, unknown>
    if (typeof version !== 'string' || !supportedOcu(version)) return null
    return { version, ...(typeof previous === 'string' && supportedOcu(previous) ? { previous } : {}) }
  } catch {
    return null
  }
}

export function setActiveOcu(active: ActiveOcu): void {
  mkdirSync(ocuToolsDir(), { recursive: true })
  const temporary = `${activeFile()}.${process.pid}`
  writeFileSync(temporary, JSON.stringify(active))
  renameSync(temporary, activeFile())
}

type Exec = (file: string, args: string[]) => Promise<string>
const execute: Exec = (file, args) =>
  new Promise((resolve, reject) =>
    execFile(file, args, { timeout: 300_000, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' }, (error, stdout, stderr) =>
      error ? reject(new Error(stderr.trim() || error.message)) : resolve(stdout),
    ),
  )

/** Installs one exact release under Ramu's own tools folder, beside any other and never globally. */
export async function installOcu(
  release: string = OCU_VERSION,
  exec: Exec = execute,
  npm?: string | null,
): Promise<string> {
  if (process.platform !== 'darwin') throw new Error('App-scoped computer use currently supports macOS.')
  // npm is looked for once the person's tools are on PATH, so one only their shell knows of is found too.
  await ensureToolsOnPath()
  if (npm === undefined) npm = findExecutable('npm')
  if (!npm) throw new Error('Install Node.js (npm) first, then try again.')
  const dir = managedDir(release)
  await exec(npm, ['install', '--prefix', dir, '--no-audit', '--no-fund', `open-computer-use@${release}`])
  const installed = join(dir, OCU_BIN)
  const version = (await exec(installed, ['--version'])).trim()
  if (version !== release) throw new Error(`Installed Open Computer Use ${version}, expected ${release}.`)
  versions.clear()
  return version
}

/** How long a copy that gave no version is left before it is asked again: a broken one blocks the service each time. */
const VERSION_RETRY_MS = 60_000

const versions = new Map<string, { version: string } | { failedAt: number; path: string | undefined }>()

/**
 * The version a copy reports, remembered per path: an old copy has a different tool set and must not be used. A failure
 * is not kept: the copy runs on the person's Node, which a service started at login finds only once their shell answered.
 */
function versionOf(path: string): string | null {
  const known = versions.get(path)
  if (known && 'version' in known) return known.version
  if (known && known.path === process.env.PATH && Date.now() - known.failedAt < VERSION_RETRY_MS) return null
  try {
    const version = execFileSync(path, ['--version'], { timeout: 8000, encoding: 'utf8' }).trim()
    versions.set(path, { version })
    return version
  } catch {
    versions.set(path, { failedAt: Date.now(), path: process.env.PATH })
    return null
  }
}

/**
 * The release Ramu put in place, then its own copy of the checked one; any other copy only when it is exactly that
 * release. Failing those, the newest usable release Ramu installed before.
 */
export function ocuExecutable(): string | null {
  const configured = process.env.RAMU_OCU_PATH
  if (configured) {
    const path = findExecutable(configured)
    return path && versionOf(path) === OCU_VERSION ? path : null
  }
  const active = activeOcu()
  const own = (active && managedOcu(active.version)) ?? managedOcu(OCU_VERSION)
  if (own) return own
  const others = [
    findExecutable('ocu'),
    findExecutable('open-computer-use'),
    findExecutable('/opt/homebrew/bin/ocu'),
    findExecutable('/usr/local/bin/ocu'),
  ]
  const same = others.find((path): path is string => !!path && versionOf(path) === OCU_VERSION)
  if (same) return same
  for (const version of managedVersions()) {
    const path = supportedOcu(version) ? managedOcu(version) : null
    if (path) return path
  }
  return null
}

/** Every release Ramu has a folder for, newest first. */
export function managedVersions(): string[] {
  let names: string[] = []
  try {
    names = readdirSync(ocuToolsDir())
  } catch {}
  return names
    .flatMap((name) => /^ocu-(\d+\.\d+\.\d+)$/.exec(name)?.[1] ?? [])
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
}

/** The folders Ramu may have installed a release into: the one it runs, the checked one, then the newest. */
function managedRoots(): string[] {
  const active = activeOcu()
  const first = active ? [managedDir(active.version)] : []
  return [...new Set([...first, managedDir(OCU_VERSION), ...managedVersions().map(managedDir), ocuToolsDir()])]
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
    updateAvailable: !!installedVersion && older(installedVersion, OCU_VERSION) && !process.env.RAMU_OCU_PATH,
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

export const LOCKED_USE_STATUS = ['locked-use', 'status', '--json']
/** Open Computer Use's own Locked Use status, which changes nothing. */
const lockedUseStatus = (executable: string) =>
  new Promise<{ enabled?: unknown; installedPluginVersion?: unknown }>((resolve) =>
    execFile(executable, LOCKED_USE_STATUS, { timeout: 20_000 }, (error, stdout) => {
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

/** Starts Open Computer Use's MCP server, in the person's desktop session when this service runs outside it. */
export async function connectOcu(
  command: string,
  globalPointer = false,
  extraEnv: Record<string, string> = {},
): Promise<Client & OcuClient> {
  const launch = {
    command,
    args: ['mcp'],
    env: {
      ...(process.env as Record<string, string>),
      // Window moves and text selection need the real pointer. Open Computer Use only does that when told to.
      ...(globalPointer ? { OPEN_COMPUTER_USE_ALLOW_GLOBAL_POINTER_FALLBACKS: '1' } : {}),
      ...extraEnv,
    },
  }
  const outside = process.platform === 'darwin' && (await outsideDesktopSession())
  const client = new Client({ name: 'ramu-computer', version: '0.1.0' }, { capabilities: {} })
  await client.connect(
    new StdioClientTransport({ ...(outside ? await inDesktopSession(launch) : launch), stderr: 'ignore' }),
    { timeout: 30_000 },
  )
  return Object.assign(client, {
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
  }) as unknown as Client & OcuClient
}

/**
 * Open Computer Use (MIT): acts on one named app through the Accessibility tree and posts input to that app, so the
 * person's own cursor and focus stay theirs. Coordinates are pixels of the app screenshot that capture returns.
 */
export class OcuBackend implements ComputerBackend {
  private client: Promise<OcuClient> | null = null
  constructor(
    private readonly executable: () => string | null = ocuExecutable,
    private readonly connect: (executable: string, globalPointer: boolean) => Promise<OcuClient> = connectOcu,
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

  private tools = new WeakMap<OcuClient, Promise<OcuTool[]>>()

  /** Whether the running release takes such a call. Hosts may still run one from before a tool was added. */
  private async offers(name: string, args: string[]): Promise<boolean> {
    const client = await this.session()
    if (!client.listTools) return false
    let tools = this.tools.get(client)
    if (!tools) {
      tools = client.listTools().then((result) => result.tools)
      this.tools.set(client, tools)
      tools.catch(() => this.tools.delete(client))
    }
    return tools.then(
      (list) => unfit(list, name, args) === null,
      () => false,
    )
  }

  search(target: ComputerTarget, words: string): Promise<ComputerSearch | null> {
    return this.inTurn(target.name, async () => {
      const args = { app: target.name, text: words, max_nodes: SEARCH_NODES }
      const aimed = target.window === undefined ? args : { ...args, window_id: target.window }
      if (!(await this.offers('query', Object.keys(aimed)))) return null
      const result = await this.call('query', aimed)
      return parseSearch(result.content?.find((part) => part.type === 'text')?.text ?? '{}')
    })
  }

  /**
   * A click in the app's observed window. A web page (a browser, an Electron app) can ignore an ordinary click without
   * any error while another app is in front, so it gets the method that addresses the window itself. So does any window
   * the agent chose, once Open Computer Use refuses, before sending anything, a click it cannot be sure reaches it.
   */
  private async click(target: ComputerTarget, args: Record<string, unknown>): Promise<ToolResult> {
    if (this.views.get(target.name)?.web) {
      try {
        return await this.call('click', { ...args, click_method: 'sky_click' })
      } catch (error) {
        if (!backgroundRefused(error)) throw error
      }
    }
    try {
      return await this.call('click', args)
    } catch (error) {
      const method = target.window === undefined ? null : /use click_method '(sky_\w+)'/i.exec(String(error))
      if (!method) throw error
      return this.call('click', { ...args, click_method: method[1] })
    }
  }

  /**
   * Keys for the observed window itself. Chromium and Electron ignore ordinary keys, without any error, while another
   * app is in front, and an app's shortcuts do nothing there either.
   */
  private async keys(name: 'type_text' | 'press_key', args: Record<string, unknown>): Promise<ToolResult> {
    try {
      return await this.call(name, { ...args, key_method: 'sky_key' })
    } catch (error) {
      if (!backgroundRefused(error)) throw error
      return this.call(name, args)
    }
  }

  private async type(target: ComputerTarget, text: string): Promise<ToolResult> {
    const args = { app: target.name, text }
    if (this.views.get(target.name)?.web) return this.keys('type_text', args)
    try {
      return await this.call('type_text', args)
    } catch (error) {
      if (/key_method 'sky_key'/i.test(String(error))) return this.keys('type_text', args)
      // No focused text field: press the keys instead when every character has one.
      const keys = /focused editable|text entry/i.test(String(error)) ? typingKeys(text) : null
      if (!keys) throw error
      let last: ToolResult | undefined
      for (const key of keys) last = await this.keys('press_key', { app: target.name, key })
      if (!last) throw error
      return last
    }
  }

  async apps(): Promise<string[]> {
    const result = await this.call('list_apps', {})
    return parseApps(result.content?.find((part) => part.type === 'text')?.text ?? '')
  }

  private views = new Map<string, { areas: string[]; web: boolean; picture?: string; tree: AppTree }>()

  /** The window Open Computer Use reads and acts on for each app; it is shared by every thread using that app. */
  private selected = new Map<string, number | undefined>()

  private turns = new Map<string, Promise<unknown>>()

  /**
   * One at a time for each app: every read numbers its elements anew, so none may come between finding an element's
   * number and acting on it.
   */
  private async inTurn<T>(app: string, work: () => Promise<T>): Promise<T> {
    const turn = (this.turns.get(app) ?? Promise.resolve()).then(work, work)
    const settled = turn.catch(() => {})
    this.turns.set(app, settled)
    try {
      return await turn
    } finally {
      if (this.turns.get(app) === settled) this.turns.delete(app)
    }
  }

  capture(target: ComputerTarget, options?: { forViewer?: boolean }): Promise<ComputerCapture> {
    return this.inTurn(target.name, () => this.look(target, options))
  }

  private async look(target: ComputerTarget, options?: { forViewer?: boolean }): Promise<ComputerCapture> {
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
    const { window } = await this.look(target, { forViewer: true })
    if (window !== target.window)
      throw new ComputerNotRun('The chosen window was closed, so the action did not run. Observe the app again.')
  }

  /** The app as a tool result shows it: Open Computer Use answers every action with the app's refreshed state. */
  private snapshot(target: ComputerTarget, result: ToolResult): ComputerCapture | undefined {
    const tree = result.content?.find((part) => part.type === 'text')?.text ?? ''
    const parsed = parseAppTree(tree)
    const areas = scrollAreas(tree)
    const before = this.views.get(target.name)
    this.views.set(target.name, {
      ...(areas.length || !before
        ? { areas, web: tree.split('\n').some((line) => WEB_PAGE.test(line)) }
        : { areas: before.areas, web: before.web }),
      picture: pictureOf(result),
      tree: parsed,
    })
    const image = result.content?.find((part) => part.type === 'image' && part.data)
    if (!image?.data) return undefined
    const { width, height } = pngSize(Buffer.from(image.data, 'base64'))
    return {
      mimeType: 'image/png',
      data: image.data,
      width,
      height,
      scale: 1,
      ...(parsed.nodes.length ? { outline: parsed.nodes } : {}),
      ...(tellsEnough(parsed.nodes) ? {} : { tellsLittle: true as const }),
      ...(parsed.truncated ? { outlineCut: true as const } : {}),
      ...(parsed.selected ? { selected: parsed.selected } : {}),
    }
  }

  /** Resolves with the app as the action left it, so a viewer sees the result without waiting for another capture. */
  async perform(
    target: ComputerTarget,
    action: ComputerAction,
    options?: ComputerPerformOptions,
  ): Promise<ComputerCapture | undefined> {
    if ('ref' in action && action.ref !== undefined) {
      const ref = Number(action.ref)
      return this.inTurn(target.name, async () =>
        this.snapshot(target, await this.actOn(target, action, ref, options?.seen ?? [])),
      )
    }
    const result = await this.act(target, action)
    return result && this.snapshot(target, result)
  }

  /** The number the app gives an element now, looking again when the last read was a short one made for a viewer. */
  private async find(target: ComputerTarget, seen: OutlineNode[], ref: number): Promise<string> {
    if (ref >= SEARCHED) return String(ref)
    const known = this.views.get(target.name)?.tree.nodes
    let now = known ? relocate(seen, ref, known) : null
    if (now === null) {
      const { outline = [], window } = await this.look(target)
      if (window !== target.window)
        throw new ComputerNotRun('The chosen window was closed, so the action did not run. Observe the app again.')
      now = relocate(seen, ref, outline)
    }
    if (now === null)
      throw new ComputerNotRun(
        `What had ref ${ref} is gone or changed, so the action did not run. Observe the app again.`,
      )
    return String(now)
  }

  /** An action on an element the agent named. Refused before anything was sent, it certainly did not run. */
  private async actOn(
    target: ComputerTarget,
    action: Extract<ComputerAction, { ref?: string }>,
    ref: number,
    seen: OutlineNode[],
  ): Promise<ToolResult> {
    const app = target.name
    if (action.kind === 'type' && !action.clear && ref >= SEARCHED)
      throw new ComputerNotRun(
        'A field found by searching takes text only with clear, which replaces what it holds. Or click it, then type without a ref. Nothing was done.',
      )
    if (action.kind === 'select' && SECRET.test(seen.find((node) => node.ref === ref)?.role ?? ''))
      throw new ComputerNotRun('What a password field holds cannot be selected by its words. Nothing was done.')
    await this.select(target)
    const element = await this.find(target, seen, ref)
    const sent = async (work: (element: string) => Promise<ToolResult>) => {
      try {
        return await work(element).catch(async (error: unknown) => {
          const same = UNCONFIRMED.test(String(error)) ? await this.sameText(target, seen, ref) : null
          if (same === null) throw error
          return work(same)
        })
      } catch (error) {
        if (SEARCH_EXPIRED.test(String(error)))
          throw new ComputerNotRun('That search result is too old, so nothing was done. Observe with find again.')
        if (NOTHING_SENT.test(String(error)))
          throw new ComputerNotRun(`${error instanceof Error ? error.message : String(error)} Nothing was done.`)
        throw error
      }
    }
    if (action.kind === 'click')
      return sent((element) =>
        this.click(target, {
          app,
          element_index: element,
          ...(action.button ? { mouse_button: action.button } : {}),
          ...(action.clickCount ? { click_count: action.clickCount } : {}),
        }),
      )
    if (action.kind === 'scroll') {
      const { direction, pages } = scrolling(action)
      return sent((element) => this.call('scroll', { app, element_index: element, direction, pages }))
    }
    if (action.kind === 'action') {
      const args = { app, element_index: element, action: action.name }
      await this.needs('perform_secondary_action', args, 'Click the control instead.')
      return sent((element) => this.call('perform_secondary_action', { ...args, element_index: element }))
    }
    if (action.kind === 'select') {
      const args = {
        app,
        element_index: element,
        text: action.text,
        ...(action.prefix ? { prefix: action.prefix } : {}),
        ...(action.suffix ? { suffix: action.suffix } : {}),
        ...(action.cursor ? { selection: `cursor_${action.cursor}` } : {}),
      }
      await this.needs('select_text', args, 'Click in the text and use Shift with the arrow keys instead.')
      return sent((element) => this.call('select_text', { ...args, element_index: element }))
    }
    if (action.clear)
      return sent((element) => this.call('set_value', { app, element_index: element, value: action.text }))
    const clicked = await sent((element) => this.click(target, { app, element_index: element }))
    this.snapshot(target, clicked)
    const now = this.views.get(app)!.tree.nodes
    const field = relocate(seen, ref, now)
    // Typing goes wherever the focus is, so it stops here rather than end up in another field.
    if (field !== null && !holdsFocus(now, field))
      throw new Error('it was clicked but did not take the focus, so nothing was typed')
    return this.type(target, action.text)
  }

  /**
   * The number a search gives a text control, for one Open Computer Use shows but refuses since it cannot confirm it.
   * Null unless exactly one control of the window can be meant.
   */
  private async sameText(target: ComputerTarget, seen: OutlineNode[], ref: number): Promise<string | null> {
    const node = seen.find((entry) => entry.ref === ref)
    const role = node && TEXT_ROLES[node.role]
    if (!role) return null
    const args = {
      app: target.name,
      role,
      max_nodes: SEARCH_NODES,
      ...(target.window === undefined ? {} : { window_id: target.window }),
    }
    if (!(await this.offers('query', Object.keys(args)))) return null
    const result = await this.call('query', args)
    const { matches = [], truncated } = JSON.parse(
      result.content?.find((part) => part.type === 'text')?.text ?? '{}',
    ) as { matches?: { index: number }[]; truncated?: boolean }
    return !truncated && matches.length === 1 ? String(matches[0]!.index) : null
  }

  private async needs(name: string, args: Record<string, unknown>, instead: string): Promise<void> {
    if (!(await this.offers(name, Object.keys(args))))
      throw new ComputerNotRun(`The Open Computer Use on this computer cannot do that, so nothing was done. ${instead}`)
  }

  private async act(target: ComputerTarget, action: ComputerAction): Promise<ToolResult | undefined> {
    const app = target.name
    if (action.kind !== 'move') await this.select(target)
    switch (action.kind) {
      case 'click':
        if (action.x === undefined || action.y === undefined)
          throw new ComputerNotRun('Click coordinates are required for an app target.')
        return this.click(target, {
          app,
          x: action.x,
          y: action.y,
          ...(action.button ? { mouse_button: action.button } : {}),
          ...(action.clickCount ? { click_count: action.clickCount } : {}),
        })
      case 'type':
        return this.type(target, action.text)
      case 'key':
        return this.keys('press_key', { app, key: ocuKey(action.key, action.modifiers) })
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
      case 'action':
      case 'select':
        throw new ComputerNotRun('That needs the ref of a control.')
      case 'scroll': {
        const { areas = [], picture, web } = this.views.get(app) ?? {}
        const area = areas[0]
        const { vertical, direction, pages } = scrolling(action)
        const { x, y } = action
        // With one scroll area, or a page, it is known what to scroll, which works in any window and without a pointer.
        // Otherwise the point says it. A chosen window takes no point, and with the real pointer on it would move that.
        if (areas.length !== 1 && !web && target.window === undefined && !this.globalPointer() && x !== undefined) {
          const args = { app, x, y, direction, pages }
          if (await this.offers('scroll', Object.keys(args))) {
            const result = await this.call('scroll', args)
            // Without any scroll area the app may only know the keys. With several, scrolling another would be wrong.
            if (area || !vertical || !picture || pictureOf(result) !== picture) return result
          }
        }
        if (area) {
          try {
            const result = await this.call('scroll', { app, element_index: area, direction, pages })
            // A web page behind another app can ignore the wheel without any error. Its page keys still work there.
            if (!vertical || !web || !picture || pictureOf(result) !== picture) return result
          } catch (error) {
            if (!vertical) throw error
          }
        }
        if (!vertical) throw new Error('Horizontal scrolling needs a scroll area in the app.')
        const times = Math.max(1, Math.min(10, Math.round(Math.abs(action.dy) / 300)))
        let last: ToolResult | undefined
        for (let i = 0; i < times; i++)
          last = await this.keys('press_key', {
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
