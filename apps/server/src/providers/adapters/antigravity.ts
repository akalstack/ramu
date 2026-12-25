import { execFile, execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { defineAdapter, parseProviderVersion, type PendingSignIn } from '../adapter'
import { newerVersion } from '@ramu/shared/version'
import { antigravityTarget, ANTIGRAVITY_MANIFESTS, resolveAntigravityAsset } from '../antigravityRelease'
import { recordOutput } from '../exitReason'
import { antigravityKeyName, antigravitySignInProblem } from '@ramu/shared/providers/environment'

/** Google's Antigravity CLI (`agy`), which serves ACP as `agy acp`. Older releases have no `acp` command. */
export const ANTIGRAVITY_CLI_MIN = '1.5.0'
/** Where the CLI keeps a login's settings and credentials, beneath its Gemini folder. */
export const ANTIGRAVITY_APP_DATA = 'antigravity-acp'

/** The CLI's file name in Ramu's own runtime folder. */
export const antigravityCliName = () => (process.platform === 'win32' ? 'agy.exe' : 'agy')
export interface ManagedAntigravity {
  executable: string
  version: string
}
/** The runtime Ramu downloaded itself: `active.json` names the version directory that holds it. */
export function managedAntigravityAt(home: string): ManagedAntigravity | null {
  try {
    const version = JSON.parse(readFileSync(join(home, 'active.json'), 'utf8'))?.version
    if (typeof version !== 'string' || !/^[\w.-]{1,40}$/.test(version)) return null
    const directory = join(home, 'versions', version)
    const executable = join(directory, antigravityCliName())
    return existsSync(executable) ? { executable, version } : null
  } catch {
    return null
  }
}

const cliVersions = new Map<string, { stamp: string; version: string | null }>()
const VERSION_READ = { timeout: 5000, encoding: 'utf8', windowsHide: true } as const
/** Tells one build of a program from the next; null when it is not there. */
function fileStamp(binary: string): string | null {
  try {
    const info = statSync(binary)
    return `${info.size}:${info.mtimeMs}`
  } catch {
    return null
  }
}
/** The version an `agy` on this computer reports, read once per file change: it takes a third of a second. */
export function antigravityCliVersion(binary: string): string | null {
  const stamp = fileStamp(binary)
  if (!stamp) return null
  const known = cliVersions.get(binary)
  if (known?.stamp === stamp) return known.version
  let version: string | null = null
  try {
    version = parseProviderVersion(execFileSync(binary, ['--version'], { ...VERSION_READ, stdio: 'pipe' }))
  } catch {}
  cliVersions.set(binary, { stamp, version })
  return version
}
/**
 * Reads the version `antigravityCliVersion` then answers from memory, without holding the service: the first start of
 * the program after a restart can take a second.
 */
export async function learnAntigravityCliVersion(binary: string): Promise<void> {
  const stamp = fileStamp(binary)
  if (!stamp || cliVersions.get(binary)?.stamp === stamp) return
  // A program that cannot be started at all throws here on Windows, and reports no version either way.
  const version = await new Promise<string>((resolve, reject) =>
    execFile(binary, ['--version'], VERSION_READ, (error, stdout) => (error ? reject(error) : resolve(stdout))),
  ).then(parseProviderVersion, () => null)
  cliVersions.set(binary, { stamp, version })
}
/** An `agy` new enough to serve ACP. */
export const servesAcp = (binary: string) => {
  const version = antigravityCliVersion(binary)
  return !!version && !newerVersion(ANTIGRAVITY_CLI_MIN, version)
}

const geminiHome = (env: NodeJS.ProcessEnv) => env.GEMINI_HOME || join(homedir(), '.gemini')
const appData = (env: NodeJS.ProcessEnv) => join(geminiHome(env), ANTIGRAVITY_APP_DATA)
/** How Ramu starts the CLI as an ACP server, told where this login keeps its files. */
export function antigravityArgs(_binary: string, env: NodeJS.ProcessEnv): string[] {
  return ['acp', '--gemini-dir', geminiHome(env), '--app-data-dir', ANTIGRAVITY_APP_DATA]
}

/**
 * MCP servers the CLI may have loaded besides the ones Ramu passes: its own config file, and the folder it keeps per
 * server it has loaded, which also covers plugins and projects.
 */
export function antigravityServerNames(env: NodeJS.ProcessEnv): string[] {
  const names: string[] = []
  try {
    const config = JSON.parse(readFileSync(join(geminiHome(env), 'config', 'mcp_config.json'), 'utf8'))
    names.push(...Object.keys(config?.mcpServers ?? {}))
  } catch {
    // Missing, empty or malformed: the CLI loads nothing from it either.
  }
  try {
    names.push(...readdirSync(join(appData(env), 'mcp')))
  } catch {
    // Nothing loaded yet.
  }
  return names
}

/** Where Google sends a CLI browser sign-in; the page shows a code to paste back. */
const CODE_REDIRECT = 'https://antigravity.google/oauth-callback'
/** Google's sign-in link as the CLI prints it, or null for anything else. */
export function antigravitySignInUrl(line: string): { url: string; state: string } | null {
  const text = line.trim()
  if (text.length > 16_384 || /\s/.test(text)) return null
  try {
    const url = new URL(text)
    const state = url.searchParams.get('state') ?? ''
    if (
      url.origin !== 'https://accounts.google.com' ||
      !url.pathname.startsWith('/o/oauth2/') ||
      url.username ||
      url.password ||
      url.searchParams.get('redirect_uri') !== CODE_REDIRECT ||
      url.searchParams.get('response_type') !== 'code'
    )
      return null
    return { url: url.href, state }
  } catch {
    return null
  }
}
/** What the sign-in page gave the person: its code, or the page's own address for this same sign-in. Null otherwise. */
export function antigravitySignInCode(response: string, state: string): string | null {
  const value = response.trim()
  if (/^[\w./~-]{1,2048}$/.test(value)) return value
  if (value.length > 16_384 || /\s/.test(value)) return null
  try {
    const url = new URL(value)
    return `${url.origin}${url.pathname}` === CODE_REDIRECT &&
      !url.username &&
      !url.password &&
      url.searchParams.get('state') === state &&
      !!url.searchParams.get('code')
      ? value
      : null
  } catch {
    return null
  }
}

/** Starts the CLI's own browser sign-in and hands back its link; the code from Google's page finishes it. */
function cliSignIn(binary: string, env: NodeJS.ProcessEnv, timeoutMs = 10 * 60_000): Promise<PendingSignIn> {
  const child = spawn(binary, [...antigravityArgs(binary, env), '--login'], {
    cwd: homedir(),
    env,
    stdio: 'pipe',
    windowsHide: true,
  })
  const output = recordOutput(child.stderr)
  let said = ''
  child.stdout.on('data', (chunk: Buffer) => {
    said = (said + chunk.toString()).slice(-400)
  })
  child.stdin.on('error', () => {})
  const ended = new Promise<number | null>((resolve) => {
    child.once('error', () => resolve(-1))
    child.once('close', (code) => resolve(code))
  })
  const stop = () => {
    if (child.exitCode !== null || child.signalCode) return
    child.kill()
    const kill = setTimeout(() => child.kill('SIGKILL'), 1000)
    kill.unref()
  }
  const timer = setTimeout(stop, timeoutMs)
  timer.unref()
  void ended.then(() => clearTimeout(timer))
  const why = () => {
    const last = (output.last() || said.trim().split('\n').pop() || '').trim()
    return last ? ` ${last.slice(0, 200)}` : ''
  }
  return new Promise((resolve, reject) => {
    const lines = createInterface({ input: child.stdout })
    lines.on('line', (line) => {
      const link = antigravitySignInUrl(line)
      if (!link) return
      lines.close()
      resolve({
        url: link.url,
        async complete(response) {
          const code = antigravitySignInCode(response, link.state)
          if (!code) throw new Error('Paste the code from the Antigravity page, or that page’s full address.')
          child.stdin.end(`${code}\n`)
          const exit = await ended
          if (exit !== 0) throw new Error(`Google did not accept the code. Start the sign-in again.${why()}`)
        },
        cancel: stop,
      })
    })
    void ended.then((code) =>
      reject(
        new Error(
          code === -1
            ? 'Cannot start the Antigravity CLI.'
            : `The Antigravity CLI stopped before it gave a link.${why()}`,
        ),
      ),
    )
  })
}

export const antigravityAdapter = defineAdapter({
  id: 'antigravity',
  browser: { integratedTools: true, providerBrowser: true, canSuppressNative: false },
  selectionTransition: { type: 'restart-and-resume' },
  binaryEnvVar: 'RAMU_ANTIGRAVITY_BIN',
  // A copy of `agy` too old to serve ACP is passed over.
  executableNames: () => ['agy'],
  usable: servesAcp,
  managedBinary: (runtimeHome) => managedAntigravityAt(runtimeHome)?.executable ?? null,
  accountEnv: (root) => ({ GEMINI_HOME: root, AGY_ACP_FORCE_FILE_STORAGE: '1' }),
  accountClearedEnv: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
  launchArgs: antigravityArgs,
  extendEnvironment: (env) => ({
    ...env,
    // The CLI keeps a Google login in one OS keyring entry shared by every login unless it believes it runs over SSH;
    // then each login keeps its own file, and Ramu never needs Keychain permission.
    SSH_CONNECTION: env.SSH_CONNECTION || '127.0.0.1 0 127.0.0.1 0',
    // Ramu updates the CLI itself, so a running chat never has its executable replaced underneath it.
    AGY_CLI_DISABLE_AUTO_UPDATE: '1',
  }),
  setup: () => ({
    docsUrl: 'https://antigravity.google/docs/ide/extensions',
    installCommand: null,
    updateCommand: null,
    setupCommand: null,
    setupNote:
      "Ramu uses the Antigravity CLI (agy 1.5 or newer) you installed, or downloads Google's official CLI for you with Install runtime. Then choose Login and pick a Google account, Gemini Enterprise, a Gemini API key or Agent Platform. To use another copy, set its agy executable as the Runtime path. The Antigravity IDE is a separate application.",
  }),
  async latestRelease(_current, fetchText) {
    const target = antigravityTarget()
    if (!target) return {}
    const asset = resolveAntigravityAsset(JSON.parse(await fetchText(`${ANTIGRAVITY_MANIFESTS}/${target}.json`)))
    return asset ? { version: asset.version, downloadUrl: asset.url } : {}
  },
  // ACP initialize reports the runtime version without starting a chat or authenticating.
  probeVersion: (binary, env) =>
    new Promise((resolve, reject) => {
      const child = spawn(binary, antigravityArgs(binary, env), {
        cwd: homedir(),
        env,
        stdio: 'pipe',
        windowsHide: true,
      })
      child.stderr.resume()
      child.stdin.on('error', () => {})
      const lines = createInterface({ input: child.stdout })
      let settled = false
      const finish = (value: string | null, error?: Error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        lines.close()
        child.kill()
        const kill = setTimeout(() => child.kill('SIGKILL'), 1000)
        kill.unref()
        child.once('exit', () => clearTimeout(kill))
        error ? reject(error) : resolve(value)
      }
      const timer = setTimeout(
        () => finish(null, new Error('The Antigravity CLI did not report its version. Update it to agy 1.5 or newer.')),
        30_000,
      )
      child.once('error', () => finish(null, new Error('Cannot start the ACP runtime.')))
      child.once('exit', () => finish(null, new Error('ACP runtime stopped before reporting its version.')))
      lines.on('line', (line) => {
        try {
          const message = JSON.parse(line)
          if (message.id === 1) finish(parseProviderVersion(message.result?.agentInfo?.version ?? ''))
        } catch {}
      })
      child.stdin.write(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: { protocolVersion: 1, clientInfo: { name: 'ramu', version: '0.0.1' }, clientCapabilities: {} },
        }) + '\n',
      )
    }),
  async signInState(_binary, env) {
    try {
      const type = JSON.parse(readFileSync(join(appData(env), 'settings.json'), 'utf8'))?.auth?.type
      if (typeof type !== 'string' || !type) return { signedIn: false }
      return { signedIn: true, detail: type }
    } catch {
      return { signedIn: false }
    }
  },
  loginArgs: null,
  // The ACP runtime scans `<cwd>/.gemini/skills` and `<cwd>/.agents/skills`; the first is Antigravity's own, so other agents that read `.agents` do not pick the links up.
  skillsLaunch: (_exportDir, cwd) => ({ linkDirs: cwd ? [join(cwd, '.gemini', 'skills')] : [] }),
  async signIn({ installed, binary, accountId, acpSignIn, env, method }) {
    if (!installed) throw new Error('Install the Antigravity CLI first.')
    const chosen = method ?? { method: 'oauth-personal' as const }
    const problem = antigravitySignInProblem(chosen, !!env[antigravityKeyName(chosen.method)])
    if (problem) throw new Error(problem)
    // The runtime reads the method and the Google Cloud project from its own settings; keys stay in the environment.
    const dir = appData(env)
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const project = chosen.gcpProject?.trim(),
      location = chosen.gcpLocation?.trim()
    const file = join(dir, 'settings.json')
    const previous = existsSync(file) ? readFileSync(file, 'utf8') : null
    writeFileSync(
      file,
      JSON.stringify({
        auth: { type: chosen.method },
        ...(project || location ? { gcp: { ...(project ? { project } : {}), ...(location ? { location } : {}) } } : {}),
      }),
      { mode: 0o600 },
    )
    // A failed sign-in must not read as signed in with the new method.
    const restore = () => {
      if (previous === null) rmSync(file, { force: true })
      else writeFileSync(file, previous, { mode: 0o600 })
    }
    const browser = chosen.method === 'oauth-personal' || chosen.method === 'oauth-business'
    if (browser) {
      const pending = await cliSignIn(binary, env).catch((error) => {
        restore()
        throw error
      })
      return {
        url: pending.url,
        async complete(code) {
          try {
            await pending.complete(code)
          } catch (error) {
            pending.cancel()
            restore()
            throw error
          }
        },
        cancel() {
          pending.cancel()
          restore()
        },
      }
    }
    try {
      await acpSignIn('antigravity', chosen.method, accountId)
    } catch (error) {
      restore()
      throw error
    }
  },
  updatePlan({ config, binary, findExecutable, installRuntime, runtimeHome }) {
    const custom = config.antigravity?.binary?.trim() || process.env.RAMU_ANTIGRAVITY_BIN
    const managed = binary.startsWith(runtimeHome)
    // An `agy` you installed updates itself, even one too old to serve ACP yet, so no second copy is downloaded.
    const own = (custom || !managed) && findExecutable(binary)
    if (own) return { command: own, args: ['update'] }
    if (custom)
      throw new Error('Update this custom Antigravity runtime yourself, or clear its path to let Ramu manage it.')
    return { install: installRuntime }
  },
})
