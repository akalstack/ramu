import { execFile } from 'node:child_process'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import {
  matchesPublished,
  parseReleases,
  pickRelease,
  ToolUpdates,
  type ToolReleases,
  type ToolUpdatesHost,
} from '../background/toolUpdates'
import { officialText } from '../providers/providers'
import {
  LOCKED_USE_STATUS,
  OCU_VERSION,
  activeOcu,
  connectOcu,
  installOcu,
  managedDir,
  managedOcu,
  managedVersions,
  ocuExecutable,
  ocuPermissions,
  ocuUpdateStatus,
  parseApps,
  setActiveOcu,
  supportedOcu,
} from './ocu'

const PACKAGE = 'open-computer-use'
const REGISTRY = `https://registry.npmjs.org/${PACKAGE}`
/** The tools Ramu calls and every argument it sends; a release without one of them cannot be used. */
const NEEDED: Record<string, string[]> = {
  list_apps: [],
  list_windows: ['app'],
  get_app_state: ['app', 'window_id', 'max_tree_nodes'],
  click: ['app', 'element_index', 'x', 'y', 'mouse_button', 'click_count', 'click_method'],
  set_value: ['app', 'element_index', 'value'],
  type_text: ['app', 'text', 'key_method'],
  press_key: ['app', 'key', 'key_method'],
  scroll: ['app', 'element_index', 'direction', 'pages'],
  drag: ['app', 'from_x', 'from_y', 'to_x', 'to_y'],
}

export interface OcuTool {
  name: string
  inputSchema?: { properties?: Record<string, unknown>; required?: string[] }
}

/** What is missing from a release's tools for Ramu, or null when they fit. */
export function toolProblem(tools: OcuTool[]): string | null {
  for (const [name, args] of Object.entries(NEEDED)) {
    const tool = tools.find((entry) => entry.name === name)
    if (!tool) return `it no longer has the ${name} tool`
    const missing = args.find((arg) => !(arg in (tool.inputSchema?.properties ?? {})))
    if (missing) return `its ${name} tool no longer takes ${missing}`
    const added = (tool.inputSchema?.required ?? []).find((arg) => !args.includes(arg))
    if (added) return `its ${name} tool now needs ${added}`
  }
  return null
}

type Output = { stdout: string; stderr: string }
type Run = (file: string, args: string[], env?: Record<string, string>) => Promise<Output>
const execute: Run = (file, args, env) =>
  new Promise((resolve, reject) =>
    execFile(
      file,
      args,
      { timeout: 60_000, maxBuffer: 1024 * 1024, encoding: 'utf8', env: { ...process.env, ...env } },
      (error, stdout, stderr) =>
        error ? reject(new Error(stderr.trim() || error.message)) : resolve({ stdout, stderr }),
    ),
  )

/** Keeps a release being checked apart from the one in use: its helper would otherwise replace the running one. */
const CHECK_ENV = { OPEN_COMPUTER_USE_AGENT_SOCKET_NAMESPACE: 'ramu-update-check' }
const packageOf = (version: string) => join(managedDir(version), 'node_modules', PACKAGE)
const appOf = (version: string) => join(packageOf(version), 'dist/Open Computer Use.app')

/** The identity macOS ties permissions and the lock screen approval to. */
async function signer(version: string, run: Run): Promise<{ id: string; team: string }> {
  const { stderr } = await run('/usr/bin/codesign', ['-dv', appOf(version)])
  const id = /^Identifier=([\w.-]+)$/m.exec(stderr)?.[1]
  const team = /^TeamIdentifier=([A-Z0-9]{10})$/m.exec(stderr)?.[1]
  if (!id || !team) throw new Error('The installed Open Computer Use has no signing team to compare with.')
  return { id, team }
}

async function lockedUse(executable: string, run: Run) {
  try {
    const raw = JSON.parse((await run(executable, LOCKED_USE_STATUS, CHECK_ENV)).stdout) as Record<string, unknown>
    return { on: raw.enabled === true && raw.clientApproved === true, ready: raw.available === true }
  } catch {
    return { on: false, ready: false }
  }
}

/**
 * Checks an installed release before it is used: its package and signature, that it starts with the tools Ramu needs,
 * and one read that changes nothing. Throws why it cannot be used; resolves with what macOS would ask for again.
 */
export async function verifyRelease(
  version: string,
  integrity: string,
  current: string,
  run: Run = execute,
  connect: typeof connectOcu = connectOcu,
): Promise<string | null> {
  if (!matchesPublished(managedDir(version), PACKAGE, integrity))
    throw new Error('its package does not match what npm published')
  const { id, team } = await signer(current, run)
  await run('/usr/bin/codesign', [
    '--verify',
    '--deep',
    '--strict',
    `-R=notarized and anchor apple generic and certificate leaf[subject.OU] = "${team}" and identifier "${id}"`,
    appOf(version),
  ]).catch(() => {
    throw new Error('it is not signed and notarized by the same developer')
  })
  const executable = join(managedDir(version), 'node_modules/.bin/ocu')
  try {
    const client = await connect(executable, false, CHECK_ENV).catch(() => {
      throw new Error('it did not start')
    })
    try {
      const { tools } = await client.listTools()
      const problem = toolProblem(tools as OcuTool[])
      if (problem) throw new Error(problem)
      const apps = (await client.callTool({ name: 'list_apps', arguments: {} })) as {
        isError?: boolean
        content?: { text?: string }[]
      }
      if (apps.isError || !parseApps(apps.content?.[0]?.text ?? '').length)
        throw new Error('it could not list this Mac’s apps')
    } finally {
      await client.close().catch(() => {})
    }
    const before = managedOcu(current)
    if (!before) return null
    const read = (file: string, args: string[]) => run(file, args, CHECK_ENV).then(({ stdout }) => stdout)
    const [had, has] = [await ocuPermissions(before, read), await ocuPermissions(executable, read)]
    if (had?.allGranted && !has?.allGranted) return 'macOS asks for Accessibility or Screen Recording again'
    const [was, is] = [await lockedUse(before, run), await lockedUse(executable, run)]
    if (was.on && (!is.on || (was.ready && !is.ready)))
      return 'working behind the lock screen needs your approval again'
    return null
  } finally {
    await stopHelpers(version, run)
  }
}

/** Ends the helper apps a checked or removed release left running. */
async function stopHelpers(version: string, run: Run): Promise<void> {
  const pattern = `^${appOf(version).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/`
  await run('/usr/bin/pkill', ['-f', pattern]).catch(() => {})
}

export interface OcuUpdatesHost extends ToolUpdatesHost {
  /** Ends the running helper, so the next call starts the release now in place. */
  close(): Promise<void>
  /** Starts the release now in place and reads something harmless from it. */
  start(): Promise<unknown>
  warm(): void
}

/** The release Ramu installed and runs; null for a custom path, someone else's copy, or none. */
function currentOcu(): string | null {
  if (process.env.RAMU_OCU_PATH) return null
  const { installedVersion } = ocuUpdateStatus()
  return installedVersion && managedOcu(installedVersion) && ocuExecutable() === managedOcu(installedVersion)
    ? installedVersion
    : null
}

/** Keeps Ramu's own copy of Open Computer Use current. A custom path is never touched. */
export class OcuUpdates extends ToolUpdates {
  constructor(
    host: OcuUpdatesHost,
    releases: () => Promise<ToolReleases> = async () =>
      parseReleases(await officialText(REGISTRY), 'Open Computer Use'),
    install: (version: string) => Promise<unknown> = installOcu,
    verify: (version: string, integrity: string, current: string) => Promise<string | null> = verifyRelease,
    idleCheckMs?: number,
  ) {
    super(
      {
        name: 'Open Computer Use',
        tested: OCU_VERSION,
        runsHere: () => process.platform === 'darwin',
        supports: supportedOcu,
        releases,
        pick: (found) => pickRelease(found, supportedOcu, OCU_VERSION),
        installation: ocuUpdateStatus,
        current: currentOcu,
        active: activeOcu,
        setActive: setActiveOcu,
        installed: (version) => !!managedOcu(version),
        versions: managedVersions,
        install,
        verify,
        swap: async (next) => {
          const before = activeOcu()
          try {
            await host.close()
            setActiveOcu(next)
            try {
              await host.start()
            } catch {
              await host.close()
              if (before) setActiveOcu(before)
              throw new Error('it did not start in place of the earlier one')
            }
            return true
          } finally {
            host.warm()
          }
        },
        remove: async (version) => {
          await stopHelpers(version, execute)
          await rm(managedDir(version), { recursive: true, force: true }).catch(() => {})
        },
      },
      host,
      idleCheckMs,
    )
  }
}
