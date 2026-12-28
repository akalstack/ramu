import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { AgentSessionInfo } from '@ramu/shared/types'
import { z } from 'zod'
import type { TerminalService } from '../workspace/pty'
import type { HeavyKind } from '@ramu/shared/heavyCommands'
import { REPOSITORY_INPUT } from '../workspace/agentRepositories'
import { launchWhenRoom, type CommandQueue } from '../background/commandQueue'

/** The launch tool's whole guide, read when the agent loads the tool; the session's instructions carry its rules. */
const LAUNCH_DESCRIPTION = `Use background_terminal_launch for a development server or watcher that should remain running after your reply. The user can inspect and stop it in Background commands. Commands run on this thread's execution host, in this session's checkout; repository runs one in another repository's own folder instead, and the answer's cwd says which. After a host restart, saved commands without a verified process handle are Unknown and their saved output is read-only; inspect and verify them before starting anything again. Ramu never replays saved launches automatically. In Full access it launches directly, and in Auto so does the repository's own dev, build or test command exactly as the repository names it; otherwise each launch asks the person to approve the exact command once, and a refusal must be respected. Never use it to bypass a restriction. A command whose stoppedBy is "user" was stopped by the person; do not restart it without a new instruction. Heavy commands (installs, full test suites, builds, typechecks) take turns on the host with other threads': the launch returns once it has room, with a note saying how long it waited. App and browser launches take turns one at a time: reuse one per task and close it when done. Work that runs elsewhere (a cloud build, a CI run, a deploy, a store upload) takes no turn: launch it here and end your reply saying you continue when it ends; do not watch it in your turn (gh run watch, sleep).

To wait for background commands, call background_terminal_wait instead of sleeping or polling inspect. Pass ids, an array of the ids background_terminal_launch returned; optionally outputIncludes, an array of plain texts such as ["ready", "error"] (not a pattern); quietSeconds; and timeoutSeconds (seconds, default 300). It returns when a command exits, prints one of those texts, writes nothing for quietSeconds, or timeoutSeconds passes, with the new output. Wait before you rely on a server, finish your turn or report a result that depends on the command. If you end your reply saying you will continue once commands you launched in this turn end (tests, a build), Ramu shows the thread as running its checks and sends you a message when the last of them ends, so you carry on then.`

/** What every session is told; restart, approval and queueing details are in the launch tool's own description. */
export const BACKGROUND_TERMINAL_GUIDE = `Use background_terminal_launch for a development server or watcher that should keep running after your reply. Respect a refused launch, never use it to bypass a restriction, and do not restart a command the person stopped (stoppedBy "user") without a new instruction. App and browser launches take turns one at a time: reuse one per task and close it when done. Work that runs elsewhere (a cloud build, a CI run, a deploy, a store upload): launch it here and end your reply saying you continue when it ends; do not watch it in your turn (gh run watch, sleep).

To wait for background commands, call background_terminal_wait instead of sleeping or polling inspect: pass ids from background_terminal_launch and optionally outputIncludes (plain texts such as ["ready", "error"], not a pattern), quietSeconds and timeoutSeconds (seconds, default 300). Wait before you rely on a server, finish your turn or report a result that depends on the command. If you end your reply saying you will continue once commands you launched in this turn end (tests, a build), Ramu sends you a message when the last of them ends.`

/**
 * The authenticated MCP connection supplies the session; tool arguments cannot select a host, thread or path. A named
 * repository is one the session may work on, and its folder is the host's own record of it.
 */
export function registerBackgroundTerminalTools(
  server: McpServer,
  terminals: TerminalService,
  source: AgentSessionInfo,
  current: () => AgentSessionInfo,
  /** Asks the person through the thread's existing approval prompt. Resolves false when refused. */
  requestApproval?: (detail: string, signal?: AbortSignal) => Promise<boolean>,
  /** Where heavy commands wait for room, and what says which are. */
  heavy?: { queue: CommandQueue; kindOf: (command: string, cwd: string) => HeavyKind | null },
  /** The dev, build and test commands of the repository in a folder, which Auto access runs without asking. */
  ownCommands: (cwd: string) => string[] = () => [],
  /** Told when a wait call starts on commands and, through the result, which of them it saw end. */
  watch: (ids: readonly string[]) => (ended: readonly string[]) => void = () => () => {},
  /** The folder of a repository the agent named; throws for one it may not work on. */
  folderOf?: (repository: string) => { name: string; cwd: string },
) {
  const unchanged = (session: AgentSessionInfo) =>
    session.id === source.id && session.taskId === source.taskId && session.cwd === source.cwd
  const full = (session: AgentSessionInfo) => source.settings.access === 'full' && session.settings.access === 'full'
  // The autonomy policy runs the project's own dev, test and build commands by themselves in Auto: exactly the command
  // the project names, nothing chained to it, in that project's checkout. Allow edits still asks, since the agent may
  // have just changed what that command runs.
  const projectOwn = (session: AgentSessionInfo, command: string, cwd: string) => {
    if (source.settings.access !== 'auto' || session.settings.access !== 'auto') return false
    const line = command.trim().replace(/\s+/g, ' ')
    return ownCommands(cwd).some((own) => own.trim().replace(/\s+/g, ' ') === line)
  }
  const scope = () => {
    const session = current()
    if (!unchanged(session)) throw new Error('The terminal session scope changed. Reconnect before trying again.')
    return session
  }
  const result = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }] })
  server.registerTool(
    'background_terminal_launch',
    {
      description: LAUNCH_DESCRIPTION,
      inputSchema: {
        command: z.string().trim().min(1).max(4000),
        repository: z.string().trim().min(1).max(200).optional().describe(REPOSITORY_INPUT),
      },
    },
    async ({ command, repository }, extra) => {
      let session = scope()
      if (repository && !folderOf) throw new Error('This thread cannot name another repository here.')
      const place = repository ? folderOf!(repository) : null
      const folder = () => place?.cwd ?? scope().cwd
      // App-owned MCP tools can be auto-approved by providers, so outside Full access every launch needs the person's
      // approval of this exact command. The approval is single-use and bound to the access mode it was asked under.
      if (!full(session) && !projectOwn(session, command, folder())) {
        if (!requestApproval)
          throw new Error(
            'Managed background commands require Full access on this host. Use the native command permission flow instead.',
          )
        const access = session.settings.access
        const allowed = await requestApproval(
          `Run this command in the background${place ? ` in ${place.name} (${place.cwd})` : ''} and keep it running after the reply:\n\n${command}`,
          extra.signal,
        )
        if (!allowed)
          throw new Error('The person declined this background command. Do not retry it without a new request.')
        session = scope()
        if (session.settings.access !== access)
          throw new Error('Access changed while waiting. Request the command again.')
      }
      const launched = await launchWhenRoom(
        heavy?.queue,
        { taskId: session.taskId, sessionId: source.parentId ?? source.id, command },
        heavy?.kindOf(command, folder()) ?? null,
        extra.signal,
        () => {
          const now = scope()
          return terminals.launchBackground(now.taskId, null, folder(), command, source.parentId ? 'helper' : undefined)
        },
      )
      return result(launched.note ? { ...launched.info, waitedForRoom: launched.note } : launched.info)
    },
  )
  server.registerTool(
    'background_terminal_list',
    {
      description: 'List managed background commands belonging to this thread, including completed commands.',
      inputSchema: {},
    },
    () => result(terminals.listBackground(scope().taskId)),
  )
  server.registerTool(
    'background_terminal_inspect',
    {
      description:
        'Read state and the most recent output of a managed background command in this thread. Output is a bounded tail; cursor counts all output characters.',
      inputSchema: { id: z.string().uuid() },
    },
    ({ id }) => result(terminals.inspectBackground(scope().taskId, id)),
  )
  server.registerTool(
    'background_terminal_wait',
    {
      description:
        'Wait for managed background commands in this thread instead of sleeping or polling. Returns when a command exits, its output contains one of outputIncludes (case-insensitive, colors ignored), it writes nothing for quietSeconds, or timeoutSeconds passes. With mode "all", waits until every command has exited or matched. Output printed before the call counts unless newOutputOnly is true; set it when waiting for the next rebuild of a watcher. Reports why it returned, each command\'s state and exit code, and the last output.',
      inputSchema: {
        ids: z.array(z.string().uuid()).min(1).max(8),
        outputIncludes: z.array(z.string().trim().min(1).max(200)).max(8).default([]),
        mode: z.enum(['any', 'all']).default('any'),
        newOutputOnly: z.boolean().default(false),
        quietSeconds: z.number().int().min(2).max(600).optional(),
        timeoutSeconds: z.number().int().min(1).max(1800).default(300),
      },
    },
    async ({ ids, outputIncludes, mode, newOutputOnly, quietSeconds, timeoutSeconds }, extra) => {
      const seen = watch(ids)
      let ended: string[] = []
      try {
        const waited = await terminals.waitBackground(scope().taskId, ids, {
          mode,
          includes: outputIncludes,
          newOutputOnly,
          ...(quietSeconds === undefined ? {} : { quietMs: quietSeconds * 1000 }),
          timeoutMs: timeoutSeconds * 1000,
          signal: extra.signal,
        })
        ended = waited.commands.filter((command) => command.state !== 'running').map((command) => command.id)
        return result(waited)
      } finally {
        seen(ended)
      }
    },
  )
  server.registerTool(
    'background_terminal_stop',
    {
      description:
        'Stop a managed command in this thread. Request graceful stop first; force is only available after that request. Final output stays readable.',
      inputSchema: { id: z.string().uuid(), force: z.boolean().default(false) },
    },
    ({ id, force }) => {
      const session = scope()
      const command = terminals.inspectBackground(session.taskId, id)
      if (!command.capabilities.stop && command.state === 'unknown')
        throw new Error(
          'No verified process handle is available. Inspect saved output and verify the command on its host; it cannot be stopped through this record.',
        )
      if (force && command.state === 'running') throw new Error('Try a normal stop before force stop.')
      if (force && !command.capabilities.forceStop) throw new Error('Force stop is unavailable on this host.')
      return result(terminals.stopBackground(session.taskId, id, force))
    },
  )
}
