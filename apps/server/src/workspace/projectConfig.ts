import { closeSync, fstatSync, openSync, readFileSync, realpathSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'
import { z } from 'zod'
import { appPreferences } from '../ipc/preferences'
import { STACK_IDS } from '@ramu/shared/stacks'
import { FINISH_LINES, MAX_SHIP_ROUNDS } from '@ramu/shared/ship'
import { FULL_SUITE_PLACES } from '@ramu/shared/landing'
import { commitBranchInfo, git } from './git'

export const projectActionSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(60),
  command: z.string().trim().min(1).max(4000),
  keys: z.string().max(40).optional(),
  /** Agents running this command wait for room on the host, as they do for installs, test suites and builds. */
  heavy: z.boolean().optional(),
})

const shipRounds = z.number().int().min(0).max(MAX_SHIP_ROUNDS)

/** How far Ship may carry a change in this repository: it can only stop the loop earlier than the host would. */
export const shipConfigSchema = z.object({
  finishLine: z.enum(FINISH_LINES).optional(),
  maxCiFixes: shipRounds.optional(),
  maxReviewRounds: shipRounds.optional(),
  /** `false` keeps a step with a person here whatever the host is set to; `true` grants nothing. */
  sendReplies: z.boolean().optional(),
  autoMerge: z.boolean().optional(),
  autoDeploy: z.boolean().optional(),
  autoShip: z.boolean().optional(),
  push: z.boolean().optional(),
  archive: z.boolean().optional(),
})
export type ShipConfig = z.infer<typeof shipConfigSchema>

/**
 * How **Deliver** carries a thread's work: `pr` opens a pull request, `merge` lands it on the default branch here, `push`
 * lands it and pushes. `checks` are the full suite the repository's lander runs once per batch before main moves (the
 * stack's test and build when absent); `fullSuite` says where. `generated` files are rebuilt by `run` after every batch
 * and take the default branch's copy on a conflict; a conflict in `keyed` files (translation catalogs, one `key: value,`
 * per line) merges by key. `autoFix` hands a failed delivery (a conflict, a failing check, a landing that could not
 * finish) to the thread's agent once by itself; without it the person chooses **Fix with agent**.
 */
export const deliverConfigSchema = z.object({
  mode: z.enum(['pr', 'merge', 'push']).optional(),
  checks: z.array(z.string().trim().min(1).max(1000)).max(10).optional(),
  generated: z
    .array(
      z.object({
        files: z.array(z.string().trim().min(1).max(300)).min(1).max(20),
        run: z.string().trim().min(1).max(1000),
      }),
    )
    .max(20)
    .optional(),
  keyed: z.array(z.string().trim().min(1).max(300)).max(20).optional(),
  fullSuite: z.enum(FULL_SUITE_PLACES).optional(),
  autoFix: z.boolean().optional(),
  /**
   * Deploy stages after landing, in order: a plugin's deliver target and an environment. Production waits for the
   * person's approval unless `approve` is false; other environments go by themselves unless it is true. Keys come
   * from the plugin's connector, never from here.
   */
  after: z
    .array(
      z
        .object({
          target: z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
          env: z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/),
          approve: z.boolean().optional(),
          build: z.string().trim().min(1).max(1000).optional(),
          dir: z
            .string()
            .trim()
            .min(1)
            .max(300)
            .refine((dir) => !dir.split(/[\\/]/).includes('..') && !/^([\\/]|[A-Za-z]:)/.test(dir), {
              message: 'A folder inside the repository',
            })
            .optional(),
        })
        .strict(),
    )
    .max(6)
    .optional(),
})
export type DeliverConfig = z.infer<typeof deliverConfigSchema>

/** Repository configuration deliberately excludes credentials, binaries and permission escalation. */
export const projectConfigSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  agent: z
    .object({
      preferredProvider: z.string().trim().min(1).max(80).optional(),
      preferredModel: z.string().trim().min(1).max(200).optional(),
    })
    .optional(),
  actions: z
    .array(projectActionSchema)
    .max(30)
    .refine(
      (actions) => new Set(actions.map((action) => action.id)).size === actions.length,
      'Action IDs must be unique',
    )
    .optional(),
  workspace: z
    .object({
      defaultCheckoutMode: appPreferences.shape.defaultCheckoutMode.removeDefault().optional(),
      branchPrefix: appPreferences.shape.worktreeBranchPrefix.removeDefault().optional(),
      branchNaming: z
        .preprocess((value) => (value === 'summary-slug' ? 'fixed' : value), z.enum(['fixed', 'semantic', 'custom']))
        .optional(),
      branchInstructions: appPreferences.shape.worktreeBranchInstructions.removeDefault().optional(),
    })
    .optional(),
  /** What a new project was started with, so later threads know how to run, build, test and deploy it. */
  stack: z
    .object({
      id: z.enum(STACK_IDS).optional(),
      /** A framework an agent looked up rather than one of Ramu's stacks, such as Tauri. */
      name: z.string().trim().min(1).max(60).optional(),
      dev: z.string().trim().min(1).max(1000).optional(),
      build: z.string().trim().min(1).max(1000).optional(),
      test: z.string().trim().min(1).max(1000).optional(),
      /**
       * A cheap check, such as a type check, Ramu runs after each goal turn that changed files. Read only from the default
       * branch, like `test` and `build` for goals.
       */
      quickCheck: z.string().trim().min(1).max(1000).optional(),
      /** Stores data in a Postgres database. */
      database: z.boolean().optional(),
      /** An argument list, run before each production deploy from Ramu. */
      migrate: z.array(z.string().min(1).max(1000)).min(1).max(50).optional(),
      /** The path the uptime watch checks on the live address, such as `/api/health`. */
      healthPath: z
        .string()
        .max(200)
        .regex(/^\/(?!\/)[^\s\\#]*$/, 'A path on the live address, starting with one /')
        .optional(),
    })
    .optional(),
  ship: shipConfigSchema.optional(),
  deliver: deliverConfigSchema.optional(),
  commit: z
    .object({
      commitStyle: appPreferences.shape.commitStyle.removeDefault().optional(),
      commitInstructions: appPreferences.shape.commitInstructions.removeDefault().optional(),
    })
    .optional(),
})

export type ProjectConfig = z.infer<typeof projectConfigSchema>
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
      return { source, config: projectConfigSchema.parse(JSON.parse(readFileSync(fd, 'utf8'))) }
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
