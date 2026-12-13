// What every `ramu` command shares: the profile it works on, calls to the running server, errors and strict flags.
import { runtimeInvoke, type RuntimeResult } from '@ramu/client-runtime'
import type { ArgsDef, CommandDef } from 'citty'
import { loadConfig } from '../config'
import { developmentCheckout } from '../ramuDaemons'
import { resolveServiceSocket } from '../background/runningService'

type CliConfig = ReturnType<typeof loadConfig>

/** The flags any command accepts, wherever they appear; they choose the profile and how a started server listens. */
export const GLOBAL_ARGS = {
  'data-dir': {
    type: 'string',
    valueHint: 'dir',
    description: "Profile directory (default: the desktop app's, so both share threads and settings)",
  },
  listen: {
    type: 'string',
    valueHint: '[host:]port',
    description: 'Also accept authenticated network clients (a bare port binds 127.0.0.1)',
  },
  'private-network': {
    type: 'boolean',
    description:
      'Permit a non-loopback --listen address without TLS when every device that can reach it is on a network you trust (a VPN or a LAN)',
  },
  discoverable: {
    type: 'boolean',
    description: "With --listen: let devices on the same network see this host's name and find it when pairing",
  },
  'tls-cert': { type: 'string', valueHint: 'file', description: 'Serve the network listener over HTTPS' },
  'tls-key': { type: 'string', valueHint: 'file', description: 'The key for --tls-cert' },
  'public-url': {
    type: 'string',
    valueHint: 'https://…',
    description: 'The address of your own tunnel to this host (cloudflared, Tailscale Funnel, ngrok)',
  },
  worktrees: {
    type: 'string',
    valueHint: 'dir',
    description: 'Where isolated workspaces are created (default: ~/.ramu/worktrees)',
  },
} as const satisfies ArgsDef

type GlobalFlags = Partial<Record<keyof typeof GLOBAL_ARGS, string | true>>

/** The global flags this run was given, set once before the command runs. */
export const globals: GlobalFlags = {}

/**
 * Takes the global flags out of the command line, so they work before or after the command's name, as `--name value`
 * or `--name=value`. What is left goes to the command.
 */
export function splitGlobalFlags(argv: readonly string[]): { globals: GlobalFlags; rest: string[] } {
  const globals: GlobalFlags = {}
  const rest: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg === '--') {
      rest.push(...argv.slice(i))
      break
    }
    const [flag, inline] = splitFlag(arg)
    const def = flag ? GLOBAL_ARGS[flag as keyof typeof GLOBAL_ARGS] : undefined
    if (!def) {
      rest.push(arg)
      continue
    }
    const name = flag as keyof typeof GLOBAL_ARGS
    if (def.type === 'boolean') {
      if (inline !== undefined) throw new CliUsageError(`--${name} takes no value`)
      globals[name] = true
      continue
    }
    const value = inline ?? argv[++i]
    if (value === undefined || (inline === undefined && value.startsWith('--')))
      throw new CliUsageError(`--${name} needs a value`)
    globals[name] = value
  }
  return { globals, rest }
}

/** `--name=value` → ['name', 'value']; `--name` → ['name', undefined]; anything else → [null, undefined]. */
function splitFlag(arg: string): [string | null, string | undefined] {
  if (!arg.startsWith('--') || arg === '--') return [null, undefined]
  const equals = arg.indexOf('=')
  return equals === -1 ? [arg.slice(2), undefined] : [arg.slice(2, equals), arg.slice(equals + 1)]
}

/** A mistake in how a command was typed; reported with a pointer to that command's help. */
export class CliUsageError extends Error {}

export function fail(message: string): never {
  console.error(`ramu: ${message}`)
  process.exit(1)
}

/**
 * Wraps a command that runs, so a flag it does not know or a word too many is an error instead of being read as
 * something else. `variadic` lets the last positional take the rest of the words, such as a prompt.
 */
export function leaf<const T extends ArgsDef>(
  path: string,
  def: Omit<CommandDef<T>, 'args' | 'run'> & {
    args?: T
    variadic?: boolean
    run: NonNullable<CommandDef<T>['run']>
  },
): CommandDef<T> {
  const { variadic, run, ...rest } = def
  return {
    ...rest,
    run: (context) => {
      const problem = checkArgs(context.rawArgs, def.args ?? {}, variadic ?? false)
      if (problem) fail(`${problem}. Run ramu ${path} --help.`)
      return run(context)
    },
  }
}

/** The first thing wrong with how a command was typed, or null. */
export function checkArgs(rawArgs: readonly string[], args: ArgsDef, variadic: boolean): string | null {
  const known = new Map<string, ArgsDef[string]>()
  for (const [name, def] of Object.entries(args)) {
    if (def.type === 'positional') continue
    known.set(name, def)
    for (const alias of 'alias' in def ? [def.alias ?? []].flat() : []) known.set(alias, def)
  }
  const positionals = Object.values(args).filter((def) => def.type === 'positional').length
  const words: string[] = []
  for (let i = 0; i < rawArgs.length; i++) {
    const arg = rawArgs[i]!
    if (arg === '--') {
      words.push(...rawArgs.slice(i + 1))
      break
    }
    if (arg.startsWith('-') && arg.length > 1 && !/^-\d/.test(arg)) {
      const [flag, inline] = arg.startsWith('--') ? splitFlag(arg) : [arg.slice(1), undefined]
      const def = known.get(flag!)
      if (!def) {
        if (flag!.startsWith('no-') && known.get(flag!.slice(3))?.type === 'boolean') continue
        return `unknown option ${arg.split('=')[0]}`
      }
      if (def.type !== 'boolean' && inline === undefined) {
        const value = rawArgs[i + 1]
        if (value === undefined || value.startsWith('--')) return `${arg} needs a value`
        i++
      }
      continue
    }
    words.push(arg)
  }
  if (!variadic && words.length > positionals) return `unexpected argument "${words[positionals]}"`
  return null
}

let loaded: CliConfig | undefined
/** The profile's paths, read once the global flags have set their environment variables. */
export function config(): CliConfig {
  if (!loaded)
    try {
      const profile = loadConfig(process.env, developmentCheckout(process.argv[1] ?? '') !== null)
      // The socket follows TMPDIR, which differs between the app that started the service and this shell; unless
      // RAMU_SOCKET names one, the command finds the running service where it really listens.
      loaded = process.env.RAMU_SOCKET
        ? profile
        : { ...profile, socketPath: resolveServiceSocket(profile.userData, profile.socketPath) }
    } catch (error) {
      fail((error as Error).message)
    }
  return loaded
}

/** Run through the desktop app's own runtime (the `ramu` it puts on the PATH) rather than an npm install. */
export const fromApp = () => process.env.RAMU_TERMINAL_COMMAND === '1'

export function notRunningMessage(): string {
  return fromApp()
    ? 'Ramu is not running. Open the Ramu app, or run ramu serve.'
    : 'Ramu is not running. Start it with ramu up or ramu serve.'
}

/** True when the call failed because no server listens on this profile's socket. */
function isNotRunning(error: unknown): boolean {
  return /ENOENT|ECONNREFUSED|ENOTSOCK/.test(String((error as { code?: string } | null)?.code))
}

/** Calls the running server; a server that is not running, or an error it returns, ends the command with its message. */
export function invoke<M extends string>(method: M, args: unknown[] = []): Promise<RuntimeResult<M>> {
  return runtimeInvoke(config().socketPath, method, args).catch(failed)
}

const failed = (error: unknown): never =>
  fail(isNotRunning(error) ? notRunningMessage() : error instanceof Error ? error.message : String(error))

/** The same call for a method whose result type the caller names. */
export function call<T>(method: string, args: unknown[] = []): Promise<T> {
  return invoke(method, args) as Promise<T>
}

/** The same call, or null from a running server older than the method. */
export function callIfKnown<T>(method: string, args: unknown[] = []): Promise<T | null> {
  return runtimeInvoke(config().socketPath, method, args).then(
    (value) => value as T,
    (error: unknown) => (/Unknown method/.test(String(error)) ? null : failed(error)),
  )
}

/** Calls the running server, or gives null when it is not running or refuses, for commands that also work offline. */
export function tryInvoke<M extends string>(method: M, args: unknown[] = []): Promise<RuntimeResult<M> | null> {
  return runtimeInvoke(config().socketPath, method, args).catch(() => null)
}

export function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Prints JSON with --json, or the lines otherwise. */
export function output(json: boolean | undefined, value: unknown, lines: () => void) {
  if (json) console.log(JSON.stringify(value, null, 2))
  else lines()
}

export const interactive = () => Boolean(process.stdin.isTTY && process.stdout.isTTY)
