import { closeSync, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative } from 'node:path'
import {
  deliverConfigSchema,
  projectConfigSchema,
  shipConfigSchema,
  unknownProjectConfigKeys,
  type DeliverConfig,
  type ProjectConfig,
  type ShipConfig,
} from '@ramu/shared/projectConfig'
import { commitBranchInfo, git } from './git'

export interface ProjectConfigResult {
  source?: 'ramu.json' | '.ramu/config.json'
  config: ProjectConfig
  error?: string
}

/**
 * The project's own commands agents' runs of which count as heavy: actions marked `heavy`, and the stack's build and
 * test. Read from the checkout the agent works in.
 */
export function projectHeavyCommands(root: string | null): string[] {
  const { config } = loadProjectConfig(root)
  return [
    ...(config.actions ?? []).filter((action) => action.heavy).map((action) => action.command),
    ...[config.stack?.build, config.stack?.test].filter((command): command is string => !!command),
  ]
}

/** The project's own dev, build and test commands, which an agent in Auto access starts without a card. */
export function projectOwnCommands(root: string | null): string[] {
  const { config } = loadProjectConfig(root)
  return [config.stack?.dev, config.stack?.build, config.stack?.test].filter((command): command is string => !!command)
}

const warnedKeys = new Set<string>()

/** A file written for a newer Ramu still loads: keys this release doesn't know are ignored, said once per file. */
function warnUnknownKeys(path: string, raw: unknown): void {
  const fresh = unknownProjectConfigKeys(raw).filter((key) => !warnedKeys.has(`${path}\0${key}`))
  if (!fresh.length) return
  for (const key of fresh) warnedKeys.add(`${path}\0${key}`)
  console.warn(`Ignoring keys this version of Ramu does not know in ${path}: ${fresh.join(', ')}`)
}

/** A read never runs commands, creates folders or allocates a workspace. Primary file wins, even if invalid. */
export function loadProjectConfig(root: string | null): ProjectConfigResult {
  if (!root) return { config: {} }
  for (const source of ['ramu.json', '.ramu/config.json'] as const) {
    let fd: number | undefined
    try {
      const base = realpathSync(root)
      const path = realpathSync(join(base, source))
      const rel = relative(base, path)
      if (isAbsolute(rel) || rel === '..' || rel.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`))
        throw new Error('Outside project')
      fd = openSync(path, 'r')
      const stat = fstatSync(fd)
      if (!stat.isFile() || stat.size > 256 * 1024) throw new Error('Invalid configuration file')
      const raw: unknown = JSON.parse(readFileSync(fd, 'utf8'))
      const config = projectConfigSchema.parse(raw)
      warnUnknownKeys(path, raw)
      return { source, config }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
      return { source, config: {}, error: 'Project configuration is invalid or unavailable.' }
    } finally {
      if (fd !== undefined) closeSync(fd)
    }
  }
  return { config: {} }
}

/** Shipping starts without the fresh copy when the Git host is this slow; the last fetched one applies then. */
const FETCH_WAIT_MS = 15_000
const UNREADABLE_SHIP: ShipConfig = {
  finishLine: 'pull-request',
  sendReplies: false,
  autoMerge: false,
  autoDeploy: false,
  autoShip: false,
  push: false,
  archive: false,
}

/**
 * The project's own test or build command as committed on the default branch, for checking a goal Ramu gave a thread:
 * Ramu runs it itself, outside the thread's access, so the checkout's copy an agent could edit is never read.
 */
export async function committedStackCommand(
  root: string,
  which: 'test' | 'build' | 'quickCheck',
): Promise<string | null> {
  const ref = await committedConfigRef(root, false)
  if (!ref) return null
  for (const source of ['ramu.json', '.ramu/config.json']) {
    const text = await git(root, ['show', `${ref}:${source}`]).catch(() => null)
    if (text === null) continue
    if (text.length > 256 * 1024) return null
    try {
      const parsed = projectConfigSchema.shape.stack.safeParse((JSON.parse(text) as { stack?: unknown }).stack)
      return parsed.success ? (parsed.data?.[which] ?? null) : null
    } catch {
      return null
    }
  }
  return null
}

/** The default branch's committed ref: the Git host's copy when there is one, else the local branch. */
export async function committedConfigRef(root: string, fetch: boolean): Promise<string | null> {
  const { defaultBranch } = await commitBranchInfo(root).catch(() => ({ defaultBranch: null }))
  if (!defaultBranch) return null
  // A local default branch can carry commits nobody reviewed. Fetched first when an agent starts shipping, so a
  // remote-tracking ref rewritten in the checkout is replaced by what the host has.
  const remote = `refs/remotes/origin/${defaultBranch}`
  if (fetch)
    await Promise.race([
      git(root, ['fetch', '--quiet', '--no-tags', 'origin', `+refs/heads/${defaultBranch}:${remote}`]).catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, FETCH_WAIT_MS).unref?.()),
    ])
  return (await git(root, ['rev-parse', '--verify', '--quiet', remote]).catch(() => '')).trim()
    ? remote
    : `refs/heads/${defaultBranch}`
}

/**
 * The `ship` limits as committed on the default branch, never the checkout's copy: an agent works in the checkout and
 * could otherwise raise its own finish line. Null when there is no default branch or no file there.
 */
export async function committedShipConfig(root: string, options: { fetch?: boolean } = {}): Promise<ShipConfig | null> {
  const ref = await committedConfigRef(root, !!options.fetch)
  if (!ref) return null
  for (const source of ['ramu.json', '.ramu/config.json']) {
    const text = await git(root, ['show', `${ref}:${source}`]).catch(() => null)
    if (text === null) continue
    // A limit the team wrote but Ramu cannot read stops at the earliest line rather than at none.
    if (text.length > 256 * 1024) return UNREADABLE_SHIP
    try {
      const parsed = shipConfigSchema.safeParse((JSON.parse(text) as { ship?: unknown }).ship ?? {})
      return parsed.success ? parsed.data : UNREADABLE_SHIP
    } catch {
      return UNREADABLE_SHIP
    }
  }
  return null
}

/**
 * The `deliver` settings as committed on the default branch: Ramu runs its checks and generators itself, so a copy an
 * agent edited in its checkout is never read. Empty when there is none or it cannot be read.
 */
export async function committedDeliverConfig(root: string): Promise<DeliverConfig> {
  const ref = await committedConfigRef(root, false)
  if (!ref) return {}
  for (const source of ['ramu.json', '.ramu/config.json']) {
    const text = await git(root, ['show', `${ref}:${source}`]).catch(() => null)
    if (text === null) continue
    if (text.length > 256 * 1024) return {}
    try {
      const parsed = deliverConfigSchema.safeParse((JSON.parse(text) as { deliver?: unknown }).deliver ?? {})
      return parsed.success ? parsed.data : {}
    } catch {
      return {}
    }
  }
  return {}
}

/**
 * The project configuration file committed on the default branch, by its name, with its text; `text` is null when the
 * branch has none, and `file` then names the one to create.
 */
export async function committedConfigFile(
  root: string,
): Promise<{ ref: string; file: 'ramu.json' | '.ramu/config.json'; text: string | null } | null> {
  const ref = await committedConfigRef(root, false)
  if (!ref) return null
  for (const file of ['ramu.json', '.ramu/config.json'] as const) {
    const text = await git(root, ['show', `${ref}:${file}`]).catch(() => null)
    if (text === null) continue
    if (text.length > 256 * 1024) throw new Error(`${file} is too large to change.`)
    return { ref, file, text }
  }
  return { ref, file: 'ramu.json', text: null }
}

/** The configuration files Ramu reads, in order; the first one a checkout has is the one it edits. */
const CONFIG_FILES = ['ramu.json', '.ramu/config.json'] as const

/**
 * The project configuration file in the project's own checkout, as the Project scope edits it: the one the checkout
 * has, else `ramu.json` to create. `error` says why it can't be edited (a link out of the repository, too large).
 */
export async function checkoutConfigFile(
  root: string,
): Promise<{ file: (typeof CONFIG_FILES)[number]; text: string | null; error: string | null }> {
  const base = realpathSync(root)
  for (const file of CONFIG_FILES) {
    const path = join(base, file)
    let real: string
    try {
      real = realpathSync(path)
    } catch (error) {
      // A link to nothing is not a missing file: writing to it could create a file outside the repository.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT' && !lstatSync(path, { throwIfNoEntry: false })) continue
      return { file, text: null, error: 'Ramu cannot read the configuration file.' }
    }
    const rel = relative(base, real)
    if (isAbsolute(rel) || rel.startsWith('..'))
      return {
        file,
        text: null,
        error: 'The configuration file links outside the repository, so Ramu leaves it as it is.',
      }
    const text = await readFile(real, 'utf8')
    if (text.length > 256 * 1024) return { file, text: null, error: 'The configuration file is too large to change.' }
    return { file, text, error: null }
  }
  return { file: 'ramu.json', text: null, error: null }
}

/** Writes the checkout's configuration file; Ramu never commits or pushes it, so the person reviews it in Git. */
export async function writeCheckoutConfig(
  root: string,
  file: (typeof CONFIG_FILES)[number],
  text: string,
): Promise<void> {
  const path = join(realpathSync(root), file)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, text)
}

/** Whether the checkout's configuration file has changes Git hasn't committed, a new file included. */
export async function configEdited(root: string, file: string): Promise<boolean> {
  return !!(await git(root, ['status', '--porcelain', '--', file]).catch(() => '')).trim()
}
