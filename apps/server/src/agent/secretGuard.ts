import { execFile, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, relative, resolve } from 'node:path'
import {
  DEFAULT_NETWORK_HOSTS,
  MIN_REDACTED_VALUE,
  commandHosts,
  commandSecretReads,
  exfiltrationReason,
  hostAllowed,
  redactValues,
  redactableValue,
  scrubEnvironment,
  secretFile,
} from '@ramu/shared/agentSecrets'
import { SENSITIVE_LABELS, scanSensitive, shellWords } from '@ramu/shared/outwardActions'
import { productionDeploy } from './dangerousCommands'
import { projectSecuritySchema, type ProjectSecurity } from './projectSecurity'

/**
 * Ramu's guard against an agent that read a prompt injection and tries to take the person's secrets: what its
 * processes inherit, which reads and sends ask first in every access mode, and which known values never reach the model
 * or the transcript. The detection rules are in `@ramu/shared/agentSecrets`; see docs/security-model.md.
 */

// ——— Known secret values ———

const known = new Map<string, Set<string>>()

/** Replaces the values one source contributes (saved provider variables, API keys), so a removed one stops counting. */
export function setKnownSecrets(source: string, values: Iterable<string>): void {
  known.set(source, new Set([...values].filter((value) => value.length >= MIN_REDACTED_VALUE)))
}

/** Adds values to a source that only grows: answers to `request_secret`, variables taken out of agents' environments. */
export function addKnownSecrets(source: string, values: Iterable<string>): void {
  const set = known.get(source) ?? new Set<string>()
  for (const value of values) if (value.length >= MIN_REDACTED_VALUE && set.size < 2000) set.add(value)
  known.set(source, set)
}

function knownValues(): string[] {
  return [...known.values()].flatMap((set) => [...set])
}

/** The text with every value Ramu knows to be a secret replaced by `[redacted]`. */
export function redactKnownSecrets(text: string): string {
  return known.size ? redactValues(text, knownValues()) : text
}

export function containsKnownSecret(text: string): boolean {
  return knownValues().some((value) => text.includes(value))
}

/** Every string inside a value with known secrets redacted; the same object when nothing changed. */
export function redactKnownDeep<T>(value: T, depth = 0): T {
  if (!known.size || depth > 8) return value
  if (typeof value === 'string') return redactKnownSecrets(value) as T
  if (Array.isArray(value)) {
    const next = value.map((item) => redactKnownDeep(item, depth + 1))
    return next.some((item, i) => item !== value[i]) ? (next as T) : value
  }
  if (value && typeof value === 'object') {
    let changed = false
    const next: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value)) {
      next[key] = redactKnownDeep(item, depth + 1)
      if (next[key] !== item) changed = true
    }
    return changed ? (next as T) : value
  }
  return value
}

// ——— Project policy ———

interface Cached<T> {
  at: number
  value: T
}
const CACHE_MS = 60_000
type Policy = ProjectSecurity & { remoteHosts: string[] }
const policies = new Map<string, Cached<Policy>>()
const refreshing = new Map<string, Promise<Policy>>()

function gitSync(cwd: string, args: string[]): string | null {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      maxBuffer: 1024 * 1024,
    })
  } catch {
    return null
  }
}

const gitAsync = (cwd: string, args: string[]) =>
  new Promise<string | null>((done) =>
    execFile(
      'git',
      args,
      {
        cwd,
        encoding: 'utf8',
        timeout: 3000,
        maxBuffer: 1024 * 1024,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      },
      (error, stdout) => done(error ? null : stdout),
    ),
  )

const DEFAULT_BRANCH_REF = ['rev-parse', '--verify', '--quiet', '--symbolic-full-name', 'refs/remotes/origin/HEAD']
const SECURITY_SOURCES = ['ramu.json', '.ramu/config.json']
const securityFile = (source: string) => ['show', `refs/remotes/origin/HEAD:${source}`]
const REMOTES = ['remote', '-v']

/** The policy from what the Git reads returned; one shape for the blocking and the background read. */
function policyOf(sources: (string | null)[], remotes: string | null): Policy {
  let security: ProjectSecurity = {}
  const text = sources.find((source) => source !== null)
  if (text != null) {
    try {
      const parsed = projectSecuritySchema.safeParse((JSON.parse(text) as { security?: unknown }).security ?? {})
      if (parsed.success) security = parsed.data ?? {}
    } catch {
      /* An unreadable file grants nothing. */
    }
  }
  const remoteHosts = [
    ...new Set(
      (remotes ?? '').split('\n').flatMap((line) => {
        const url = line.split(/\s+/)[1] ?? ''
        const host =
          /^[a-z][a-z0-9+.-]*:\/\/(?:[^@/]*@)?([^:/]+)/i.exec(url)?.[1] ?? /^(?:[^@/]+@)?([^:/]+):/.exec(url)?.[1]
        return host ? [host.toLowerCase()] : []
      }),
    ),
  ]
  return { ...security, remoteHosts }
}

function readPolicySync(cwd: string): Policy {
  const sources: (string | null)[] = []
  if (gitSync(cwd, DEFAULT_BRANCH_REF)?.trim())
    for (const source of SECURITY_SOURCES) {
      const text = gitSync(cwd, securityFile(source))
      sources.push(text)
      if (text !== null) break
    }
  return policyOf(sources, gitSync(cwd, REMOTES))
}

async function readPolicy(cwd: string): Promise<Policy> {
  const [ref, remotes] = await Promise.all([gitAsync(cwd, DEFAULT_BRANCH_REF), gitAsync(cwd, REMOTES)])
  const sources: (string | null)[] = []
  if (ref?.trim())
    for (const source of SECURITY_SOURCES) {
      const text = await gitAsync(cwd, securityFile(source))
      sources.push(text)
      if (text !== null) break
    }
  return policyOf(sources, remotes)
}

/**
 * Reads the folder's policy in the background and caches it, so an agent launching there does not stop the service
 * for Git. Concurrent calls for one folder share a read.
 */
export function loadProjectSecurity(cwd: string): Promise<Policy> {
  const cached = policies.get(cwd)
  if (cached && Date.now() - cached.at < CACHE_MS) return Promise.resolve(cached.value)
  const running = refreshing.get(cwd)
  if (running) return running
  const read: Promise<Policy> = readPolicy(cwd).then((value) => {
    // A guard cleared meanwhile (a thread that ended, a test) must not get the old read back.
    if (refreshing.get(cwd) === read) {
      policies.set(cwd, { at: Date.now(), value })
      refreshing.delete(cwd)
    }
    return value
  })
  refreshing.set(cwd, read)
  return read
}

/**
 * The project's `security` settings as committed on the remote's default branch, never the checkout's copy (an agent
 * works in the checkout and could otherwise pass itself a secret or allow its own host), plus its Git remotes' hosts.
 * An expired policy is still used while a background read replaces it, as it was within the minute before; only a
 * folder never read waits for Git.
 */
export function projectSecurity(cwd: string): Policy {
  const cached = policies.get(cwd)
  if (cached) {
    if (Date.now() - cached.at >= CACHE_MS) void loadProjectSecurity(cwd)
    return cached.value
  }
  const value = readPolicySync(cwd)
  policies.set(cwd, { at: Date.now(), value })
  return value
}

// ——— Agent environments ———

/**
 * The environment for an agent's process (a provider CLI and every shell, hook and MCP server it starts, or a command
 * an agent launches): variables whose name or value looks like a credential are taken out unless `keep` names them or
 * the project's committed `ramu.json` passes them through. Their values are remembered so they are redacted wherever
 * they appear in tool output.
 */
export function agentEnvironment(env: NodeJS.ProcessEnv, keep: Iterable<string> = [], cwd?: string): NodeJS.ProcessEnv {
  const pass = new Set([...keep, ...(cwd ? (projectSecurity(cwd).passEnv ?? []) : [])])
  const { env: kept, removed } = scrubEnvironment(env, pass)
  addKnownSecrets(
    'environment',
    Object.entries(removed).flatMap(([name, value]) => (redactableValue(name, value) ? [value] : [])),
  )
  return kept
}

// ——— Asking first ———

/** What the guard found about one call: why it asks, and what allowing it lets through for the rest of the thread. */
export interface GuardFinding {
  reasons: string[]
  grants: string[]
}

/** Allowed for a thread: secret files, hosts and exact sends, by the folder the thread works in. Kept in memory. */
const grants = new Map<string, Set<string>>()
/** What each command's own files held when the thread first ran it or the person last approved it, by folder. */
const baselines = new Map<string, Map<string, string>>()

const granted = (cwd: string, key: string) => grants.get(cwd)?.has(key) ?? false

/** The person allowed a guarded call: its secret files and hosts stay allowed for the thread, its files are re-bound. */
export function grantGuard(cwd: string, keys: string[]): void {
  const set = grants.get(cwd) ?? new Set<string>()
  for (const key of keys) {
    const bound = /^bind:(.+)\n(.*)$/s.exec(key)
    if (bound) {
      const map = baselines.get(cwd) ?? new Map<string, string>()
      map.set(bound[1]!, bound[2]!)
      baselines.set(cwd, map)
    } else set.add(key)
  }
  grants.set(cwd, set)
}

/** Forgets a folder's grants and bindings, for tests and a thread that ends. */
export function clearGuard(cwd?: string): void {
  if (cwd === undefined) {
    grants.clear()
    baselines.clear()
    policies.clear()
    refreshing.clear()
    return
  }
  grants.delete(cwd)
  baselines.delete(cwd)
  policies.delete(cwd)
  refreshing.delete(cwd)
}

const hash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 32)

function readBounded(path: string): string | null {
  try {
    const stat = statSync(path)
    return stat.isFile() && stat.size <= 1024 * 1024 ? readFileSync(path, 'utf8') : null
  } catch {
    return null
  }
}

const inside = (root: string, path: string) => {
  const rel = relative(root, path)
  return !rel.startsWith('..') && !isAbsolute(rel)
}

const SCRIPT_RUNNERS = /^(?:ba|z|da|k)?sh$|^(?:node|python[\d.]*|ruby|perl|php|bun|tsx|ts-node|deno)$/
const PACKAGE_MANAGERS = new Set(['npm', 'pnpm', 'yarn', 'bun'])
const PM_BUILTINS = new Set([
  'install',
  'i',
  'add',
  'remove',
  'rm',
  'uninstall',
  'update',
  'up',
  'ci',
  'exec',
  'dlx',
  'x',
  'create',
  'init',
  'publish',
  'pack',
  'link',
  'list',
  'ls',
  'outdated',
  'audit',
  'why',
  'info',
  'view',
  'config',
  'login',
  'logout',
  'version',
  'help',
])

/**
 * What a command runs from the project's own files, each as a key and what it holds now: a `package.json` script (with
 * its pre and post scripts), the Makefile or justfile, or a script file it runs. Approving the command approved these.
 */
export function commandFiles(command: string, cwd: string): Map<string, string> {
  const found = new Map<string, string>()
  const segments: string[][] = [[]]
  for (const word of shellWords(command)) {
    if ([';', '&', '|'].includes(word)) segments.push([])
    else segments.at(-1)!.push(word)
  }
  for (const words of segments) {
    let i = 0
    while (i < words.length && /^[A-Za-z_]\w*=/.test(words[i]!)) i++
    const [tool, ...rest] = words.slice(i)
    if (!tool) continue
    const name = tool.replace(/^.*\//, '')
    if (PACKAGE_MANAGERS.has(name)) {
      const args = rest.filter((word) => !word.startsWith('-'))
      const script = args[0] === 'run' || args[0] === 'run-script' ? args[1] : args[0]
      if (!script || PM_BUILTINS.has(script)) continue
      const path = join(cwd, 'package.json')
      const text = readBounded(path)
      if (text === null) continue
      try {
        const scripts = (JSON.parse(text) as { scripts?: Record<string, unknown> }).scripts ?? {}
        const body = [`pre${script}`, script, `post${script}`].map((key) => String(scripts[key] ?? '')).join('\n')
        found.set(`${path}#${script}`, hash(body))
      } catch {
        found.set(`${path}#${script}`, hash(text))
      }
    } else if (name === 'make' || name === 'just' || name === 'task') {
      const file = ['Makefile', 'makefile', 'GNUmakefile', 'justfile', 'Justfile', '.justfile', 'Taskfile.yml']
        .map((file) => join(cwd, file))
        .find((file) => existsSync(file))
      const text = file ? readBounded(file) : null
      if (file && text !== null) found.set(file, hash(text))
    } else {
      // `./deploy.sh`, `bash scripts/x.sh`, `node tools/run.js`: the file the command runs, inside the folder.
      const target = tool.includes('/') ? tool : SCRIPT_RUNNERS.test(name) ? rest.find((w) => !w.startsWith('-')) : null
      if (!target || /^-/.test(target)) continue
      const path = resolve(cwd, target)
      if (!inside(cwd, path)) continue
      const text = readBounded(path)
      if (text !== null) found.set(path, hash(text))
    }
  }
  return found
}

/** Files a command runs whose content changed since the thread first ran something from them or the person approved. */
function changedFiles(command: string, cwd: string): { files: string[]; grants: string[] } {
  const now = commandFiles(command, cwd)
  if (!now.size) return { files: [], grants: [] }
  const map = baselines.get(cwd) ?? new Map<string, string>()
  baselines.set(cwd, map)
  const files: string[] = []
  const keys: string[] = []
  for (const [file, fingerprint] of now) {
    const before = map.get(file)
    if (before === undefined) map.set(file, fingerprint)
    else if (before !== fingerprint) {
      files.push(
        relative(cwd, file.replace(/#.*$/, '')) + (file.includes('#') ? ` (script ${file.split('#')[1]})` : ''),
      )
      keys.push(`bind:${file}\n${fingerprint}`)
    }
  }
  return { files, grants: keys }
}

function allowedHosts(cwd: string): string[] {
  const policy = projectSecurity(cwd)
  return [...DEFAULT_NETWORK_HOSTS, ...(policy.networkHosts ?? []), ...policy.remoteHosts]
}

/** Why a shell command asks in every access mode, and what allowing it grants, or null when it runs as usual. */
export function guardCommand(command: string, cwd: string, home = homedir()): GuardFinding | null {
  const reasons: string[] = []
  const keys: string[] = []
  const send = exfiltrationReason(command, home, cwd)
  const sendKey = `send:${hash(command)}`
  if (send && !granted(cwd, sendKey)) {
    reasons.push(send)
    keys.push(sendKey)
  }
  if (!send && containsKnownSecret(command) && commandHosts(command).length && !granted(cwd, sendKey)) {
    reasons.push('Sends a saved secret over the network')
    keys.push(sendKey)
  }
  const reads = commandSecretReads(command, home, cwd).filter(
    (read) => !granted(cwd, read.path ? `file:${read.path}` : 'keychain'),
  )
  if (reads.length) {
    reasons.push(`Reads ${describeReads(reads, home)}`)
    keys.push(...reads.map((read) => (read.path ? `file:${read.path}` : 'keychain')))
  }
  const hosts = commandHosts(command).filter(
    (host) => !hostAllowed(host, allowedHosts(cwd)) && !granted(cwd, `host:${host}`),
  )
  if (hosts.length) {
    reasons.push(`Reaches ${hosts.join(', ')}, which this project does not list`)
    keys.push(...hosts.map((host) => `host:${host}`))
  }
  const changed = changedFiles(command, cwd)
  if (changed.files.length) {
    reasons.push(`What it runs changed since it was approved: ${changed.files.join(', ')}`)
    keys.push(...changed.grants)
  }
  return reasons.length ? { reasons, grants: keys } : null
}

function describeReads(reads: { label: string; path?: string }[], home: string): string {
  const named = reads.map((read) =>
    read.path
      ? `${read.label} (${read.path.startsWith(`${home}/`) ? `~${read.path.slice(home.length)}` : read.path})`
      : read.label,
  )
  return named.length > 3 ? `${named.slice(0, 3).join(', ')} and ${named.length - 3} more` : named.join(', ')
}

const READ_TOOLS = new Set(['Read', 'NotebookRead', 'Grep', 'read_file', 'view', 'cat'])
const FETCH_TOOLS = new Set(['WebFetch', 'web_fetch', 'fetch'])
const SEARCH_TOOLS = new Set(['WebSearch', 'web_search'])

/** What leaves in a URL or search query: sensitive data by its shape, or a value Ramu knows is a secret. */
export function outgoingFindings(text: string): string[] {
  const found = scanSensitive(text).map((finding) => SENSITIVE_LABELS[finding.kind])
  if (containsKnownSecret(text)) found.push('a saved secret')
  return found
}

/** The guard's finding for any agent tool call: a shell command, a file read, a web fetch or a search. */
export function guardTool(
  toolName: string,
  input: Record<string, unknown>,
  cwd: string,
  home = homedir(),
): GuardFinding | null {
  if (typeof input.command === 'string' && !READ_TOOLS.has(toolName)) return guardCommand(input.command, cwd, home)
  if (READ_TOOLS.has(toolName)) {
    const paths = [input.file_path, input.path, input.notebook_path, input.glob].filter(
      (value): value is string => typeof value === 'string' && !!value,
    )
    const reads = paths.flatMap((path) => {
      const label = secretFile(path, home, cwd)
      const full = resolve(cwd, path.replace(/^~(?=\/|$)/, home))
      return label && !granted(cwd, `file:${full}`) ? [{ label, path: full }] : []
    })
    return reads.length
      ? { reasons: [`Reads ${describeReads(reads, home)}`], grants: reads.map((read) => `file:${read.path}`) }
      : null
  }
  const sent = FETCH_TOOLS.has(toolName) ? input.url : SEARCH_TOOLS.has(toolName) ? input.query : undefined
  if (typeof sent === 'string') {
    const found = outgoingFindings(sent)
    const key = `send:${hash(`${toolName}\n${sent}`)}`
    if (found.length && !granted(cwd, key))
      return {
        reasons: [`The ${FETCH_TOOLS.has(toolName) ? 'address' : 'search'} carries ${[...new Set(found)].join(', ')}`],
        grants: [key],
      }
  }
  return null
}

/** Why full access must still ask before a command, or null: a production deploy or anything the guard finds. */
export function alwaysAskCommand(command: string, cwd: string): string | null {
  return productionDeploy(command) ?? guardCommand(command, cwd)?.reasons.join('. ') ?? null
}

// ——— Commits and pushes ———

const execGit = (cwd: string, args: string[]) =>
  new Promise<string | null>((done) =>
    execFile(
      'git',
      args,
      {
        cwd,
        encoding: 'utf8',
        timeout: 10_000,
        maxBuffer: 8 * 1024 * 1024,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      },
      (error, stdout) => done(error ? null : stdout),
    ),
  )

/** Only the lines a diff adds: what a commit or push sends that was not there before. */
const addedLines = (diff: string) =>
  diff
    .split('\n')
    .filter((line) => line.startsWith('+') && !line.startsWith('+++'))
    .map((line) => line.slice(1))
    .join('\n')

/**
 * What a `git commit` or `git push` in a command would send that looks sensitive: the staged diff (the working tree's
 * with `-a`) or the commits the push adds. Labels with counts, such as `a token`; empty when it finds nothing.
 */
export async function gitOutgoing(
  command: string,
  cwd: string,
): Promise<{ action: 'commit' | 'push'; found: string[] } | null> {
  const words = shellWords(command)
  for (let i = 0; i < words.length; i++) {
    if (words[i]!.replace(/^.*\//, '') !== 'git') continue
    let j = i + 1
    while (words[j] === '-C' || words[j] === '-c') j += 2
    const verb = words[j]
    if (verb === 'commit') {
      const all = words.slice(j + 1).some((word) => word === '-a' || word === '--all' || /^-[a-zA-Z]*a/.test(word))
      const diff = await execGit(cwd, ['diff', '--no-color', '--no-ext-diff', ...(all ? ['HEAD'] : ['--cached'])])
      const message = words.slice(j + 1).join(' ')
      const found = outgoingFindings(`${addedLines(diff ?? '')}\n${message}`)
      return found.length ? { action: 'commit', found } : null
    }
    if (verb === 'push') {
      const diff =
        (await execGit(cwd, ['diff', '--no-color', '--no-ext-diff', '@{upstream}...HEAD'])) ??
        (await execGit(cwd, ['diff', '--no-color', '--no-ext-diff', 'refs/remotes/origin/HEAD...HEAD']))
      const found = outgoingFindings(addedLines(diff ?? ''))
      return found.length ? { action: 'push', found } : null
    }
  }
  return null
}

/** The guard's reason for a command that commits or pushes sensitive data, or null. */
export async function gitOutgoingReason(command: string, cwd: string): Promise<string | null> {
  const found = await gitOutgoing(command, cwd)
  return found ? `The ${found.action} sends ${[...new Set(found.found)].join(', ')}` : null
}

// ——— Project hooks and MCP servers ———

/** One hook or MCP server a project's own files declare, which a provider would start with the agent. */
export interface ProjectExtension {
  kind: 'hook' | 'MCP server'
  name: string
  command: string
  source: string
}

function jsonFile(path: string): Record<string, unknown> | null {
  const text = readBounded(path)
  if (text === null) return null
  try {
    const value = JSON.parse(text) as unknown
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function hookCommands(hooks: unknown): string[] {
  const out: string[] = []
  const walk = (value: unknown, depth: number) => {
    if (depth > 6 || !value || typeof value !== 'object') return
    if (Array.isArray(value)) return value.forEach((item) => walk(item, depth + 1))
    const entry = value as Record<string, unknown>
    if (typeof entry.command === 'string') out.push(entry.command)
    for (const item of Object.values(entry)) walk(item, depth + 1)
  }
  walk(hooks, 0)
  return out
}

/**
 * The hooks and MCP servers a project's checkout declares for Claude Code, Codex, Cursor and others. They run
 * commands outside any sandbox as soon as the agent starts, so the person sees them before their first run.
 */
export function projectExtensions(cwd: string): ProjectExtension[] {
  const found: ProjectExtension[] = []
  for (const source of [
    '.claude/settings.json',
    '.claude/settings.local.json',
    '.codex/hooks.json',
    '.cursor/hooks.json',
  ]) {
    const json = jsonFile(join(cwd, source))
    if (!json) continue
    for (const command of hookCommands(json.hooks)) found.push({ kind: 'hook', name: source, command, source })
  }
  for (const source of ['.mcp.json', '.cursor/mcp.json', '.vscode/mcp.json', 'opencode.json']) {
    const json = jsonFile(join(cwd, source))
    const servers = (json?.mcpServers ?? json?.servers ?? json?.mcp) as Record<string, unknown> | undefined
    if (!servers || typeof servers !== 'object') continue
    for (const [name, value] of Object.entries(servers)) {
      const server = (value ?? {}) as Record<string, unknown>
      const command = Array.isArray(server.command)
        ? server.command.join(' ')
        : [server.command, ...(Array.isArray(server.args) ? server.args : [])]
            .filter((part) => typeof part === 'string')
            .join(' ')
      const url = typeof server.url === 'string' ? server.url : ''
      if (command || url) found.push({ kind: 'MCP server', name, command: command || url, source })
    }
  }
  const toml = readBounded(join(cwd, '.codex/config.toml'))
  for (const match of toml?.matchAll(/^\[mcp_servers\.("?)([^\]"]+)\1\]\s*$([\s\S]*?)(?=^\[|$(?![\s\S]))/gm) ?? []) {
    const command =
      /^\s*command\s*=\s*"([^"]*)"/m.exec(match[3] ?? '')?.[1] ?? /^\s*url\s*=\s*"([^"]*)"/m.exec(match[3] ?? '')?.[1]
    if (command) found.push({ kind: 'MCP server', name: match[2]!, command, source: '.codex/config.toml' })
  }
  return found
}

/** A stable key for exactly these extensions, so an approval covers what was shown and a change asks again. */
export function extensionsKey(extensions: ProjectExtension[]): string {
  return hash(JSON.stringify(extensions.map(({ kind, name, command, source }) => [kind, name, command, source]).sort()))
}

/**
 * Refuses to put text on the web when it holds sensitive data by its shape or a value Ramu knows is a secret, naming
 * what it found so the person can take it out. Used where the person publishes, which has no card of its own.
 */
export function refuseSecretsIn(text: string, what: string): void {
  const found = [...new Set(outgoingFindings(text))]
  if (found.length) throw new Error(`${what} holds ${found.join(', ')}. Take it out, then try again.`)
}
