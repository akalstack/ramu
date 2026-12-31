// What a thread keeps running beside the conversation: the servers its work listens on and its background commands. A
// dev server is usually itself a background command, so both kinds are one list, where each thing shows once.
import type { ThreadServer } from '../servers'
import type { BackgroundCommand } from './backgroundCommands'
import { heavyCommand } from '@ramu/shared/heavyCommands'

/** A server with the background command that runs it, when Ramu knows which one does. */
export interface RunningServer {
  key: string
  server: ThreadServer
  command?: BackgroundCommand
  /** It is all its command serves, so Stop ends the command; one of several servers is stopped by itself. */
  stopsCommand: boolean
}

export interface RunningWork {
  servers: RunningServer[]
  /** The commands no listed server stands for. */
  commands: BackgroundCommand[]
  count: number
}

/**
 * What a command builds, in words, or null for anything else. The line says it (`./gradlew assembleRelease`, `expo
 * run:ios`), and for a script that hides its tools, the build processes running under it do.
 */
export function buildName(line: string, helpers: readonly string[] = []): string | null {
  if (!helpers.length && heavyCommand(line) !== 'build') return null
  if (/(^|[^a-z])android([^a-z]|$)|\b(assemble|bundle|install)\w*(Debug|Release)\b/i.test(line)) return 'Android build'
  if (/(^|[^a-z])(ios|iphone\w*)([^a-z]|$)/i.test(line)) return 'iOS build'
  const tool = helpers.join(' ')
  if (/\bgradlew?\b/.test(line) || /Gradle/.test(tool)) return 'Gradle build'
  if (/\bxcodebuild\b/.test(line)) return 'Xcode build'
  return null
}

/**
 * The thread's running servers, then its other running commands. A server names the command Ramu ran it with by id, so
 * the two become one entry. A command the provider runs itself is known to no process, so it keeps a row of its own.
 * A build is its command's one row: the ports its tools talk over (`helpers`) are neither listed nor counted.
 */
export function runningWork(
  servers: readonly ThreadServer[],
  commands: readonly BackgroundCommand[],
  helpers: readonly ThreadServer[] = [],
): RunningWork {
  const terminals = new Map(
    commands.flatMap((command) => (command.kind === 'terminal' ? [[command.id, command] as const] : [])),
  )
  const commandOf = (server: ThreadServer) =>
    server.owner.kind === 'command' ? terminals.get(server.owner.id) : undefined
  // Several ports of one process are one thing to stop.
  const processes = new Map<string, Set<number>>()
  for (const server of servers) {
    const command = commandOf(server)
    if (command) processes.set(command.id, (processes.get(command.id) ?? new Set()).add(server.pid))
  }
  const rows = servers.map((server): RunningServer => {
    const command = commandOf(server)
    return {
      key: `${server.pid}:${server.port}`,
      server,
      ...(command ? { command } : {}),
      stopsCommand: !!command && processes.get(command.id)!.size === 1,
    }
  })
  const rest = commands
    .filter((command) => command.kind !== 'terminal' || !processes.has(command.id))
    .map((command) => {
      const own = helpers.filter((helper) => helper.owner.kind === 'command' && helper.owner.id === command.id)
      const line = command.kind === 'terminal' ? command.terminal.command : command.name
      const build = buildName(
        line,
        own.flatMap((helper) => helper.daemon ?? []),
      )
      return build ? { ...command, build } : command
    })
  return { servers: rows, commands: rest, count: rows.length + rest.length }
}
