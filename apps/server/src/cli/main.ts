// `ramu` (also `ramu-server`): runs the Ramu workspace server without the desktop app and controls a running one. The
// desktop app's `ramu` and the npm package run this same code; only where Ramu comes from differs (see fromApp).
import { defineCommand, renderUsage, runMain, type ArgsDef, type CommandDef } from 'citty'
import { runtimeVersion } from '../build'
import { parseListen } from '../config'
import { parsePublicUrl } from '../remote/network'
import { accountCommand } from './account'
import { acpCommand } from './acp'
import { browserCommand } from './browser'
import { devicesCommand } from './devices'
import { hostsCommand } from './hosts'
import { mcpCommand } from './mcp'
import { pairCommand } from './pair'
import { pluginCommand } from './plugin'
import { printCommand } from './print'
import { openCommand, restartCommand, serveCommand, startCommand, statusCommand, stopCommand } from './server'
import { CliUsageError, GLOBAL_ARGS, fail, globals, splitGlobalFlags } from './shared'
import { threadCommand } from './thread'
import { toolsCommand } from './tools'
import { tunnelCommand } from './tunnel'
import { upCommand } from './up'

const FOOTER = `ramu -p "prompt" runs one turn and prints the answer; ramu -p --help lists its options.

Global options work before or after the command, as --name value or --name=value.

Environment: RAMU_USER_DATA, RAMU_SOCKET, RAMU_LISTEN, RAMU_DEVICES_FILE, RAMU_WORKTREES,
             RAMU_ALLOW_PLAINTEXT_REMOTE, RAMU_DISCOVERABLE, RAMU_TLS_CERT, RAMU_TLS_KEY, RAMU_PUBLIC_URL,
             RAMU_DEVICE_TOKEN_DAYS (30 or never),
             RAMU_BROWSER_ORIGINS (comma-separated exact origins),
             RAMU_BROWSER_EXECUTABLE (optional host Chromium executable; Setup checks its sandbox).
A paired device has the same control as the desktop app, including shell access. Pair only devices you own.`

function ramuCommand(version: string) {
  return defineCommand({
    meta: {
      name: 'ramu',
      version,
      description: 'Ramu workspace server (agents, files, Git, terminals, routines)',
    },
    args: GLOBAL_ARGS,
    default: 'serve',
    subCommands: {
      serve: serveCommand,
      start: startCommand,
      open: openCommand,
      status: statusCommand,
      stop: stopCommand,
      restart: restartCommand,
      up: upCommand,
      pair: pairCommand,
      devices: devicesCommand,
      thread: threadCommand,
      mcp: mcpCommand,
      acp: acpCommand,
      hosts: hostsCommand,
      tunnel: tunnelCommand,
      account: accountCommand,
      browser: browserCommand,
      tools: toolsCommand,
      plugin: pluginCommand,
    },
  })
}

/** Turns the global flags into the environment the server and its profile read. */
function applyGlobals() {
  const text = (name: keyof typeof GLOBAL_ARGS) => {
    const value = globals[name]
    return typeof value === 'string' ? value : undefined
  }
  const dataDir = text('data-dir'),
    listen = text('listen'),
    worktrees = text('worktrees'),
    publicUrl = text('public-url')
  if (dataDir) process.env.RAMU_USER_DATA = dataDir
  if (worktrees) process.env.RAMU_WORKTREES = worktrees
  if (listen) {
    try {
      parseListen(listen)
    } catch (error) {
      fail((error as Error).message)
    }
    process.env.RAMU_LISTEN = listen
  }
  if (globals['private-network']) process.env.RAMU_ALLOW_PLAINTEXT_REMOTE = '1'
  if (globals.discoverable) process.env.RAMU_DISCOVERABLE = '1'
  if (text('tls-cert')) process.env.RAMU_TLS_CERT = text('tls-cert')
  if (text('tls-key')) process.env.RAMU_TLS_KEY = text('tls-key')
  if (publicUrl) {
    try {
      parsePublicUrl(publicUrl)
    } catch (error) {
      fail((error as Error).message)
    }
    process.env.RAMU_PUBLIC_URL = publicUrl
  }
}

export async function main(argv: string[]) {
  let rest: string[]
  try {
    const split = splitGlobalFlags(argv)
    Object.assign(globals, split.globals)
    rest = split.rest
  } catch (error) {
    if (error instanceof CliUsageError) fail(`${error.message}. Run ramu --help.`)
    throw error
  }
  const version = runtimeVersion(process.argv[1] ?? '')
  if (rest.some((arg) => arg === '-v' || arg === '--version')) {
    console.log(version)
    return
  }
  applyGlobals()
  const printed = printArgs(rest)
  if (printed) {
    await runMain(printCommand, { rawArgs: printed })
    return
  }
  const root = ramuCommand(version)
  await runMain(root, {
    rawArgs: rest,
    // Help names the whole command, such as `ramu devices revoke`, and the root's help ends with the environment.
    showUsage: async <T extends ArgsDef>(cmd: CommandDef<T>, parent?: CommandDef<T>) => {
      const parentMeta = parent && (parent as unknown) !== root ? await resolve(parent.meta) : undefined
      const named = parentMeta ? { ...parent, meta: { ...parentMeta, name: `ramu ${parentMeta.name}` } } : parent
      console.log(`${await renderUsage(cmd, named)}\n`)
      if ((cmd as unknown) === root) console.log(`${FOOTER}\n`)
    },
  })
}

/**
 * The arguments of `ramu -p …`, or null for any other command. `-p` is a mode rather than a command, so it may follow
 * its options, as in `ramu --model opus -p "…"`; a command line that starts with a command's name is that command.
 */
export function printArgs(rest: readonly string[]): string[] | null {
  if (!rest[0]?.startsWith('-')) return null
  const end = rest.indexOf('--')
  const at = rest.findIndex((arg, i) => (end === -1 || i < end) && (arg === '-p' || arg === '--print'))
  return at === -1 ? null : rest.filter((_, i) => i !== at)
}

async function resolve<T>(value: T | Promise<T> | (() => T | Promise<T>)): Promise<T> {
  return typeof value === 'function' ? (value as () => T | Promise<T>)() : value
}
