import { randomUUID } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { AgentProvider } from '@ramu/shared/types'
import { claudeConfigHome, claudeProjectFolder } from '../providers/adapters/claude-code'
import type { FolderPair } from '../workspace/repositoryFolder'

/** Writes a provider's own settings file in one go, through a link to where it really is. */
function rewrite(path: string, change: (text: string) => string | null): void {
  if (!existsSync(path)) return
  const file = realpathSync(path)
  const next = change(readFileSync(file, 'utf8'))
  if (next === null) return
  const temp = `${file}.ramu-${randomUUID()}`
  try {
    writeFileSync(temp, next, { flag: 'wx', mode: statSync(file).mode & 0o777 })
    renameSync(temp, file)
  } catch (error) {
    rmSync(temp, { force: true })
    throw error
  }
}

/** What Claude Code itself noted about the folder, beside its sessions there. */
function claudeMemory(env: NodeJS.ProcessEnv, folders: FolderPair): void {
  const [source, target] = folders.map((folder) => {
    const name = claudeProjectFolder(folder)
    return name && join(claudeConfigHome(env), 'projects', name, 'memory')
  })
  if (source && target && existsSync(source) && !existsSync(target)) cpSync(source, target, { recursive: true })
}

/** Claude Code's trust, tools and MCP servers of a folder, in `.claude.json` under its path. */
function claudeFolders(env: NodeJS.ProcessEnv, moved: (path: string) => string): void {
  const file = join(env.CLAUDE_CONFIG_DIR || homedir(), '.claude.json')
  if (!existsSync(file)) return
  // Claude Code holds this folder while it writes the file, so neither loses what the other wrote.
  const lock = `${realpathSync(file)}.lock`
  mkdirSync(lock)
  try {
    rewrite(file, (text) => {
      const config = JSON.parse(text) as { projects?: Record<string, unknown> }
      const added = Object.entries(config.projects ?? {}).flatMap(([path, entry]) => {
        const now = moved(path)
        return now !== path && !config.projects![now] ? [[now, entry] as const] : []
      })
      if (!added.length) return null
      return JSON.stringify({ ...config, projects: { ...config.projects, ...Object.fromEntries(added) } }, null, 2)
    })
  } finally {
    rmdirSync(lock)
  }
}

/** Codex's trust of a folder, a `[projects."<path>"]` table in `config.toml`. Only trust is taken along. */
function codexFolders(env: NodeJS.ProcessEnv, moved: (path: string) => string): void {
  rewrite(join(env.CODEX_HOME || join(homedir(), '.codex'), 'config.toml'), (text) => {
    const tables = [
      ...text.matchAll(/^\[projects\.("(?:[^"\\]|\\.)*")\][ \t]*\r?\n(?:(?!\[).*\r?\n)*?trust_level\s*=\s*"(\w+)"/gm),
    ].map((match) => ({ path: JSON.parse(match[1]!) as string, trust: match[2]! }))
    const known = new Set(tables.map((table) => table.path))
    const added = tables.flatMap(({ path, trust }) => {
      const now = moved(path)
      return now !== path && !known.has(now) ? [`[projects.${JSON.stringify(now)}]\ntrust_level = "${trust}"\n`] : []
    })
    return added.length ? `${text.replace(/\n*$/, '\n\n')}${added.join('\n')}` : null
  })
}

/**
 * What the person allowed in a folder, in the provider's own settings, holds for its new name too. Entries are only
 * added; the old ones stay, as the provider leaves them for any folder that went.
 */
export function followFolderSettings(
  provider: AgentProvider,
  env: NodeJS.ProcessEnv,
  folders: FolderPair,
  moved: (path: string) => string,
): void {
  if (provider === 'claude-code') {
    claudeMemory(env, folders)
    claudeFolders(env, moved)
  } else if (provider === 'codex') codexFolders(env, moved)
}
