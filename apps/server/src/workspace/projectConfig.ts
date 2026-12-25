import { closeSync, fstatSync, openSync, readFileSync, realpathSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'
import { projectConfigSchema, unknownProjectConfigKeys, type ProjectConfig } from '@ramu/shared/projectConfig'
import { commitBranchInfo, git } from './git'

export interface ProjectConfigResult {
  source?: 'ramu.json' | '.ramu/config.json'
  config: ProjectConfig
  error?: string
}

/**
 * The project's own commands agents' runs of which count as heavy, from the checkout the agent works in. `marked` are
 * those someone said are heavy: `heavyCommands` and actions marked `heavy`. `stack` are its build and test, which are
 * taken for heavy until they are measured to be light. The stack's quick check is in neither.
 */
export function projectHeavyCommands(root: string | null): { marked: string[]; stack: string[] } {
  const { config } = loadProjectConfig(root)
  return {
    marked: [
      ...(config.heavyCommands ?? []),
      ...(config.actions ?? []).filter((action) => action.heavy).map((action) => action.command),
    ],
    stack: [config.stack?.build, config.stack?.test].filter((command): command is string => !!command),
  }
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
        throw new Error('Outside repository')
      fd = openSync(path, 'r')
      const stat = fstatSync(fd)
      if (!stat.isFile() || stat.size > 256 * 1024) throw new Error('Invalid configuration file')
      const raw: unknown = JSON.parse(readFileSync(fd, 'utf8'))
      const config = projectConfigSchema.parse(raw)
      warnUnknownKeys(path, raw)
      return { source, config }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
      return { source, config: {}, error: 'Repository configuration is invalid or unavailable.' }
    } finally {
      if (fd !== undefined) closeSync(fd)
    }
  }
  return { config: {} }
}

/** The project's own test or build command as committed on the default branch, not as a checkout may have edited it. */
export async function committedStackCommand(root: string, which: 'test' | 'build'): Promise<string | null> {
  const ref = await committedConfigRef(root)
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
async function committedConfigRef(root: string): Promise<string | null> {
  const { defaultBranch } = await commitBranchInfo(root).catch(() => ({ defaultBranch: null }))
  if (!defaultBranch) return null
  const remote = `refs/remotes/origin/${defaultBranch}`
  return (await git(root, ['rev-parse', '--verify', '--quiet', remote]).catch(() => '')).trim()
    ? remote
    : `refs/heads/${defaultBranch}`
}
