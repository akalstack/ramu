import { execFile } from 'node:child_process'
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { basename, delimiter, dirname, isAbsolute, join, posix, win32 } from 'node:path'
import type { AgentProvider, AgentSettings } from '@ramu/shared/types'
import type { ProviderConfiguration } from '@ramu/shared/providers/providers'
import { supportsProviderAccounts, usableAccountId } from '@ramu/shared/providers/providers'
import { claudeCredential } from '@ramu/shared/providers/claudeCredentials'
import { scopedEnvironment, type ProviderEnvironmentValues } from '@ramu/shared/providers/environment'
import { managedAntigravityAt } from './adapters/antigravity'
import { providerAdapter } from './adapters'
import { isUnifiedGrokCli } from './adapters/cursor'
import { chooseGrokCommand, GROK_COMMAND_ENV, grokCommandChosen, grokLogin, usesGrokCommand } from './grokCommand'
import { userEnvironment } from '../userEnvironment'
import { launcherTarget } from './windowsCommand'
import { redactableValue } from '@ramu/shared/agentSecrets'
import { setKnownSecrets } from '../agent/secretGuard'

let configuration: ProviderConfiguration = {}
let accountsRoot = join(homedir(), '.ramu', 'provider-accounts')
let runtimesRoot = join(homedir(), '.ramu', 'provider-clis')
export function configureProviderAccounts(root: string) {
  accountsRoot = root
  runtimesRoot = join(dirname(root), 'provider-clis')
}
export function providerRuntimeHome(provider: AgentProvider) {
  return join(runtimesRoot, provider)
}
export const managedAntigravity = () => managedAntigravityAt(providerRuntimeHome('antigravity'))
/** The login new work on `provider` uses: the chosen one while it is on, else the first one that is. */
export function providerAccountId(provider: AgentProvider) {
  return usableAccountId(configuration, provider, configuration[provider]?.accountId) ?? 'default'
}

/**
 * Whether this host has the login `id` for `provider`. A setting copied from another host can name an account added
 * there and never here.
 */
export function knownProviderAccount(provider: AgentProvider, id: string): boolean {
  const config = configuration[provider]
  return id === 'default' || id === config?.accountId || !!config?.accounts?.some((account) => account.id === id)
}

let allowAccount: (provider: AgentProvider, accountId: string, taskId: string) => boolean = () => true

/** Which logins a thread may use: those of its project's identity and those for every identity. */
export function setAccountRestriction(allow: typeof allowAccount) {
  allowAccount = allow
}

/** The provider configuration with the logins a thread's identity may not use turned off. */
export function identityConfiguration(config: ProviderConfiguration, taskId: string): ProviderConfiguration {
  return Object.fromEntries(
    Object.entries(config).map(([provider, entry]) => {
      if (!entry) return [provider, entry]
      const id = provider as AgentProvider
      const accounts = entry.accounts?.map((account) =>
        allowAccount(id, account.id, taskId) ? account : { ...account, enabled: false },
      )
      const defaultAllowed = allowAccount(id, 'default', taskId)
      const primary = entry.accountId || 'default'
      const firstAllowed = [
        ...(defaultAllowed && entry.defaultAccountEnabled !== false ? ['default'] : []),
        ...(accounts ?? []).filter((account) => account.enabled !== false).map((account) => account.id),
      ][0]
      return [
        provider,
        {
          ...entry,
          ...(accounts ? { accounts } : {}),
          ...(defaultAllowed ? {} : { defaultAccountEnabled: false }),
          ...(allowAccount(id, primary, taskId) || !firstAllowed
            ? {}
            : { accountId: firstAllowed === 'default' ? undefined : firstAllowed }),
        },
      ]
    }),
  ) as ProviderConfiguration
}

/**
 * The login a thread in this task runs on when it asked for `accountId` (or for none): that one while it is on and its
 * identity may use it, else the first login that is.
 */
export function taskAccountId(provider: AgentProvider, taskId: string, accountId?: string): string {
  const restricted = identityConfiguration(configuration, taskId)
  const chosen = usableAccountId(restricted, provider, accountId ?? restricted[provider]?.accountId)
  // Logins the identity may not use are already turned off in `restricted`.
  if (chosen) return chosen
  throw new Error(
    `No ${provider} login is turned on for this repository's identity. Turn one on in Settings → Providers, or put one in this identity.`,
  )
}
/**
 * `settings` with a login that is on: one that names a login turned off or removed since gets the next one that is, so
 * saved settings (a routine, a parent thread's) keep working. Left as they are when no login is on, for the launch
 * check to explain.
 */
export function withUsableLogin(settings: AgentSettings, taskId: string): AgentSettings {
  if (!supportsProviderAccounts(settings.provider) || settings.accountId === undefined) return settings
  try {
    const accountId = taskAccountId(settings.provider, taskId, settings.accountId)
    return accountId === settings.accountId ? settings : { ...settings, accountId }
  } catch {
    return settings
  }
}

export function providerAccountClearedEnv(provider: AgentProvider): string[] {
  return providerAdapter(provider).accountClearedEnv
}
/** Environment variables that point a CLI at one account's own config and credential directory. */
export function providerAccountEnv(provider: AgentProvider, root: string): Record<string, string> {
  return providerAdapter(provider).accountEnv(root)
}
/** Creates the account's directories. A Claude account keeps your user-level settings, skills and agents by linking them in; credentials and history stay its own. */
export function prepareProviderAccount(provider: AgentProvider, root: string) {
  mkdirSync(root, { recursive: true, mode: 0o700 })
  for (const value of Object.values(providerAccountEnv(provider, root)))
    if (value.startsWith(root) && value !== root) mkdirSync(value, { recursive: true, mode: 0o700 })
  providerAdapter(provider).prepareAccount?.(root)
}
export function providerAccountHome(provider: AgentProvider, id: string): string {
  if (!supportsProviderAccounts(provider) || !/^[a-zA-Z0-9_-]{1,80}$/.test(id) || id === 'default')
    throw new Error('Invalid provider account')
  return join(accountsRoot, provider, id)
}
export function configureProviderBinaries(value: ProviderConfiguration) {
  configuration = value
}
let customEnvironment: ProviderEnvironmentValues = {}
/** Variables from Settings → Environment variables, loaded from the host credential store. */

export function configureProviderEnvironment(value: ProviderEnvironmentValues) {
  customEnvironment = value
  setKnownSecrets(
    'provider-environment',
    Object.values(value).flatMap((entries) =>
      (entries ?? []).flatMap((entry) => (redactableValue(entry.key, entry.value) ? [entry.value] : [])),
    ),
  )
}
/** API keys saved for single logins: provider → account → the variable and the key. */
export type ProviderApiKeys = Partial<Record<AgentProvider, Record<string, { variable: string; value: string }>>>
let apiKeys: ProviderApiKeys = {}
export function configureProviderApiKeys(value: ProviderApiKeys) {
  apiKeys = value
  setKnownSecrets(
    'provider-api-keys',
    Object.values(value).flatMap((logins) => Object.values(logins ?? {}).map((key) => key.value)),
  )
}
/** Names of the saved variables and login keys that hold a Claude sign-in token, never their values. */
export function heldClaudeCredentials(): string[] {
  const variables = Object.values(customEnvironment).flat()
  const keys = Object.values(apiKeys).flatMap((logins) => Object.values(logins ?? {}))
  return [
    ...new Set([
      ...variables.filter((entry) => claudeCredential(entry.key, entry.value)).map((entry) => entry.key),
      ...keys.filter((entry) => claudeCredential(entry.variable, entry.value)).map((entry) => entry.variable),
    ]),
  ]
}
/** Whether this login runs on a key Ramu saved for it. */
export const providerApiKey = (provider: AgentProvider, accountId: string) => apiKeys[provider]?.[accountId]
const expand = (path: string) => (path.startsWith('~/') ? join(homedir(), path.slice(2)) : path)
/**
 * Where tools are installed that a desktop app's own PATH leaves out: an app opened from the Dock or a launcher gets the
 * system's bare PATH, without Homebrew or the person's own bin folders, so a tool they just installed would look missing.
 */
/**
 * Where Windows installers put command line tools. A running service keeps the PATH it started with, so a tool
 * installed since (or one whose installer only changed the PATH of new terminals) is looked for in these as well.
 */
export function windowsToolDirs(env: NodeJS.ProcessEnv = process.env, home = homedir()): string[] {
  const roaming = env.APPDATA || win32.join(home, 'AppData', 'Roaming')
  const local = env.LOCALAPPDATA || win32.join(home, 'AppData', 'Local')
  const programs = env.ProgramFiles || 'C:\\Program Files'
  return [
    // Claude Code's and other native installers.
    win32.join(home, '.local', 'bin'),
    // Version managers first, as in a terminal: fnm keeps its default Node in the alias folder itself.
    win32.join(env.FNM_DIR || win32.join(roaming, 'fnm'), 'aliases', 'default'),
    ...(env.NVM_SYMLINK ? [env.NVM_SYMLINK] : []),
    win32.join(home, '.volta', 'bin'),
    win32.join(roaming, 'npm'),
    env.PNPM_HOME || win32.join(local, 'pnpm'),
    win32.join(home, '.bun', 'bin'),
    win32.join(home, 'scoop', 'shims'),
    win32.join(local, 'Microsoft', 'WinGet', 'Links'),
    win32.join(env.ProgramData || 'C:\\ProgramData', 'chocolatey', 'bin'),
    win32.join(home, '.cargo', 'bin'),
    win32.join(programs, 'nodejs'),
    win32.join(programs, 'GitHub CLI'),
    win32.join(programs, 'Git', 'cmd'),
  ]
}

/**
 * The files a command can be in one folder. Windows starts `name.exe`, and npm leaves `name.cmd` beside a `name` shell
 * script that only Git Bash can run, so the bare name is never the answer there unless it already names its extension.
 */
export function executableFiles(dir: string, command: string, platform: NodeJS.Platform = process.platform): string[] {
  if (platform !== 'win32') return [posix.join(dir, command)]
  const path = dir ? win32.join(dir, command) : command
  return /\.(exe|cmd|bat|com)$/i.test(command) ? [path] : ['.exe', '.cmd', '.bat'].map((ext) => path + ext)
}

const usualToolDirs = () =>
  process.platform === 'win32'
    ? windowsToolDirs()
    : [
        // Version managers first: they put their folder ahead of Homebrew's in a shell, so a Node from one is the
        // Node the person's terminal runs. Their per-shell folders never reach an app.
        ...[
          process.env.FNM_DIR,
          join(homedir(), '.local/share/fnm'),
          join(homedir(), 'Library/Application Support/fnm'),
          join(homedir(), '.fnm'),
        ]
          .filter((dir): dir is string => !!dir)
          .map((dir) => join(dir, 'aliases/default/bin')),
        ...nvmDefaultBin(),
        join(homedir(), '.volta/bin'),
        join(homedir(), '.local/share/mise/shims'),
        join(homedir(), '.asdf/shims'),
        join(homedir(), '.nodenv/shims'),
        join(homedir(), '.nodebrew/current/bin'),
        ...(process.env.N_PREFIX ? [join(process.env.N_PREFIX, 'bin')] : []),
        // `pnpm env use --global` keeps Node in pnpm's own home.
        ...[process.env.PNPM_HOME, join(homedir(), 'Library/pnpm'), join(homedir(), '.local/share/pnpm')].filter(
          (dir): dir is string => !!dir,
        ),
        '/opt/homebrew/bin',
        '/usr/local/bin',
        join(homedir(), '.local/bin'),
        join(homedir(), 'bin'),
        '/home/linuxbrew/.linuxbrew/bin',
        '/snap/bin',
      ]

const versionParts = (version: string) => version.slice(1).split('.').map(Number)
const newerFirst = (a: string, b: string) => {
  const [x, y] = [versionParts(a), versionParts(b)]
  return y[0]! - x[0]! || y[1]! - x[1]! || y[2]! - x[2]!
}
/**
 * nvm has no fixed folder for its default Node: each version has its own, and `alias/default` names one as `22`,
 * `v22.11.0`, `node` or `lts/*` (which points at further alias files). An alias that names no installed version falls
 * back to the newest installed one, as a shell with that version uninstalled would have nothing better.
 */
function nvmDefaultBin(): string[] {
  const root = process.env.NVM_DIR || join(homedir(), '.nvm')
  let versions: string[]
  try {
    versions = readdirSync(join(root, 'versions/node'))
      .filter((version) => /^v\d+\.\d+\.\d+$/.test(version))
      .sort(newerFirst)
  } catch {
    return []
  }
  if (!versions.length) return []
  const readAlias = (name: string) => {
    try {
      return readFileSync(join(root, 'alias', name), 'utf8').trim()
    } catch {
      return null
    }
  }
  let alias = readAlias('default') ?? 'node'
  for (let hops = 0; hops < 3 && alias.startsWith('lts/'); hops++) alias = readAlias(alias) ?? alias
  const wanted = alias.replace(/^v/, '')
  const match = /^\d+(\.\d+){0,2}$/.test(wanted)
    ? versions.find((version) => version === `v${wanted}` || version.startsWith(`v${wanted}.`))
    : undefined
  return [join(root, 'versions/node', match ?? versions[0]!, 'bin')]
}

/**
 * What each folder on the PATH holds, for lookups made in one go: every provider looks for several names in some
 * thirty folders, and asking the disk about each name in each held the service. Read again the next moment.
 */
const heldNames = new Map<string, Set<string> | null>()
function mayHold(path: string): boolean {
  const folder = dirname(path)
  let names = heldNames.get(folder)
  if (names === undefined) {
    if (!heldNames.size) setImmediate(() => heldNames.clear())
    try {
      names = new Set(readdirSync(folder).map((name) => name.toLowerCase()))
    } catch (error) {
      // A folder that may be used but not listed is asked about each name.
      names = (error as NodeJS.ErrnoException).code === 'EACCES' ? null : new Set()
    }
    heldNames.set(folder, names)
  }
  return !names || names.has(basename(path).toLowerCase())
}

export function findExecutable(command: string): string | null {
  const candidates = isAbsolute(command)
    ? executableFiles('', command)
    : [...new Set([...(process.env.PATH ?? '').split(delimiter).filter(Boolean), ...usualToolDirs()])].flatMap((dir) =>
        executableFiles(dir, command).filter(mayHold),
      )
  return (
    candidates.find((path) => {
      try {
        accessSync(path, constants.X_OK)
        return statSync(path).isFile()
      } catch {
        return false
      }
    }) ?? null
  )
}
const PATH_MARKER = '__RAMU_PATH__'
/** The person's shell. A service started by the system may have no `SHELL`, so their account's shell stands in. */
const userShell = () => {
  if (process.env.SHELL) return process.env.SHELL
  try {
    if (userInfo().shell) return userInfo().shell!
  } catch {}
  return process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash'
}
/**
 * The PATH the person's own terminal has, for tools in folders Ramu does not know: their shell's startup files build
 * it (`fnm env`, sourcing nvm, an `export PATH=…` line in a profile or rc file), so only a login, interactive shell
 * reads them all. It can take seconds. Each folder is resolved to where it really is: fnm's lasts only as long as that
 * one shell, and links to the install that outlives it.
 */
export function loginShellPath(shell = userShell(), timeoutMs = 5000): Promise<string[]> {
  if (process.platform === 'win32') return Promise.resolve([])
  return new Promise((resolve) =>
    execFile(
      shell,
      // Startup files may print a greeting, so the answer follows a marker on its own line.
      ['-ilc', `printf '\\n${PATH_MARKER}%s\\n' "$PATH"`],
      // An interactive shell ignores SIGTERM, so a startup file that hangs is only ended by SIGKILL.
      { env: userEnvironment(), timeout: timeoutMs, killSignal: 'SIGKILL', encoding: 'utf8' },
      (_error, stdout) => {
        const line = String(stdout)
          .split('\n')
          .find((entry) => entry.startsWith(PATH_MARKER))
        const dirs = (line?.slice(PATH_MARKER.length).trim() ?? '').split(delimiter).flatMap((dir) => {
          if (!isAbsolute(dir)) return []
          try {
            return [realpathSync(dir)]
          } catch {
            return []
          }
        })
        resolve([...new Set(dirs)])
      },
    ),
  )
}

/**
 * Makes the person's tools reachable for everything Ramu starts. A service started by the system, not from a shell, gets
 * the bare system PATH: npm, npx, `gh` and provider CLIs looked missing, and a tool that begins with
 * `#!/usr/bin/env node` (npm itself, most CLIs installed with it) failed with "env: node: No such file or directory".
 * The login shell's folders go first, so a command finds the same tool it does in their terminal; a Node from a known
 * folder goes last, for when the shell gives no answer. Asks the shell each time, so a tool installed since is found.
 */
export async function ensureToolsOnPath(readShellPath: () => Promise<string[]> = loginShellPath): Promise<void> {
  if (process.platform === 'win32') {
    // Windows has no login shell to ask. The folders its installers use go last, so what the person's PATH already
    // names still wins, and a tool that starts another (npx starting node) finds it.
    const current = (process.env.PATH ?? '').split(delimiter).filter(Boolean)
    const known = new Set(current.map((dir) => dir.toLowerCase()))
    const added = windowsToolDirs().filter((dir) => !known.has(dir.toLowerCase()) && existsSync(dir))
    if (added.length) process.env.PATH = [...current, ...added].join(delimiter)
    return
  }
  const shellDirs = await readShellPath()
  const current = (process.env.PATH ?? '').split(delimiter).filter(Boolean)
  const found = [...new Set([...shellDirs, ...current])]
  process.env.PATH = found.join(delimiter)
  // Looked for once the shell's folders are in: a Node the person's own shell has needs no fallback after it.
  const node = findExecutable('node')
  if (node && !found.includes(dirname(node))) process.env.PATH = [...found, dirname(node)].join(delimiter)
}

/** The program chosen for a provider: by the person, the environment, or Ramu's own copy; null when it is looked for. */
function chosenBinary(provider: AgentProvider, overrides: ProviderConfiguration): string | null {
  const custom = overrides[provider]?.binary?.trim()
  if (custom) return expand(custom)
  const adapter = providerAdapter(provider)
  const env = process.env[adapter.binaryEnvVar]
  if (env) return expand(env)
  return adapter.managedBinary?.(providerRuntimeHome(provider)) || null
}

/** Every copy of a provider's program found by name, in the order they are preferred. */
function* foundBinaries(provider: AgentProvider): Generator<string> {
  const adapter = providerAdapter(provider)
  const names = adapter.executableNames()
  for (const dir of adapter.searchDirs(homedir()))
    for (const name of names) for (const path of executableFiles(dir, name)) if (existsSync(path)) yield path
  for (const name of names) {
    const path = findExecutable(name)
    if (path) yield path
  }
}

export function providerBinary(provider: AgentProvider, overrides = configuration): string {
  const chosen = chosenBinary(provider, overrides)
  if (chosen) return chosen
  const adapter = providerAdapter(provider)
  for (const path of foundBinaries(provider)) if (adapter.usable?.(path) ?? true) return path
  return adapter.executableNames()[0] ?? ''
}

/**
 * `providerBinary` for a provider whose programs are asked what they can do: `learn` asks each one first, so choosing
 * between them starts nothing that the service has to wait for.
 */
export async function learnedBinary(provider: AgentProvider, learn: (path: string) => Promise<void>): Promise<string> {
  const chosen = chosenBinary(provider, configuration)
  if (chosen) {
    await learn(chosen)
    return chosen
  }
  const adapter = providerAdapter(provider)
  for (const path of foundBinaries(provider)) {
    await learn(path)
    if (adapter.usable?.(path) ?? true) return path
  }
  return adapter.executableNames()[0] ?? ''
}

/** Records that a Grok Build login signs in with the `grok` command, or (false) through the SDK again. */
export const setGrokCommand = (accountId: string, on: boolean) => chooseGrokCommand(accountsRoot, accountId, on)
/** Whether threads on this Grok Build login run through the `grok` command instead of the SDK. */
export function grokCommandLogin(accountId = providerAccountId('cursor')): boolean {
  try {
    return usesGrokCommand(providerEnvironment('cursor', undefined, accountId))
  } catch {
    // A removed account: starting the thread says so.
    return false
  }
}
/** The unified `grok` on this host. It can sit beside an older `cursor-agent`, which stays the CLI Ramu updates. */
export function grokExecutable(overrides = configuration): string {
  const names = ['grok', 'agent', 'cursor-agent']
  const found = [
    providerBinary('cursor', overrides),
    ...providerAdapter('cursor')
      .searchDirs(homedir())
      .flatMap((dir) => names.flatMap((name) => executableFiles(dir, name))),
    ...names.map(findExecutable),
  ].find((path): path is string => !!path && existsSync(path) && isUnifiedGrokCli(path))
  if (!found)
    throw new Error(
      'The grok command is not installed on this computer. Install Grok Build 2 or newer from docs.grok.com/build, then sign in again.',
    )
  return found
}

/** Claude Code CLI executable for the Agent SDK, unwrapping npm `.cmd` launchers on Windows. */
export function claudeExecutable(overrides = configuration): string {
  const binary = providerBinary('claude-code', overrides)
  return (process.platform === 'win32' && launcherTarget(binary)) || binary
}
export function providerEnvironment(
  provider: AgentProvider,
  overrides = configuration,
  accountId = overrides[provider]?.accountId || 'default',
  /** The folder the process works in, so it commits as that project's identity. */
  cwd?: string,
): NodeJS.ProcessEnv {
  const env = userEnvironment({}, cwd)
  let accountEnv: Record<string, string> = {}
  if (accountId !== 'default') {
    if (!overrides[provider]?.accounts?.some((account) => account.id === accountId))
      throw new Error('The selected provider account no longer exists')
    const root = providerAccountHome(provider, accountId)
    // Credentials remain in the CLI's own store; Ramu stores only profile names/IDs.
    prepareProviderAccount(provider, root)
    accountEnv = providerAccountEnv(provider, root)
    Object.assign(env, accountEnv)
    for (const key of providerAccountClearedEnv(provider)) delete env[key]
  }
  // Variables set in Ramu win over the inherited shell; an account's own config folders still win over them.
  // A Claude sign-in token saved earlier is never passed on; one in the person's own shell stays as they set it.
  for (const [key, value] of Object.entries(scopedEnvironment(customEnvironment, provider)))
    if (!(key in accountEnv) && !claudeCredential(key, value)) env[key] = value
  // A key saved for this login wins over the same variable set for the whole provider.
  const saved = apiKeys[provider]?.[accountId]
  if (saved && !claudeCredential(saved.variable, saved.value)) env[saved.variable] = saved.value
  const extended =
    providerAdapter(provider).extendEnvironment?.(env, {
      overrides,
      binary: () => providerBinary(provider, overrides),
      expand,
    }) ?? env
  // Agents inherit the person's environment as their own shells do. Claude Code's own scrub would also force every
  // session into its default permission mode, so each access level would ask about every action: drop it even when
  // the host's environment sets it.
  if (provider === 'claude-code') delete extended.CLAUDE_CODE_SUBPROCESS_ENV_SCRUB
  if (provider === 'cursor' && grokCommandChosen(accountsRoot, accountId) && grokLogin(extended))
    extended[GROK_COMMAND_ENV] = '1'
  return extended
}
