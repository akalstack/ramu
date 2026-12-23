import type { HookCallback, Options } from '@anthropic-ai/claude-agent-sdk'
import type { HeavyKind } from '@ramu/shared/heavyCommands'
import { laneOf, waitedNote, type CommandQueue } from '../background/commandQueue'

/** How long a heavy command may wait its turn inside one call; the person can always choose Start now. */
const LONGEST_WAIT_S = 6 * 60 * 60

const textOf = (input: unknown, field: 'command' | 'description'): string | null => {
  const value = (input as Partial<Record<typeof field, unknown>> | undefined)?.[field]
  return typeof value === 'string' ? value : null
}

/**
 * Holds Claude's heavy Bash calls (installs, test suites, builds, whole-project typechecks) until the host has room for them, and gives the room
 * back when each call ends. A call that moves its command to the background keeps the room until that command ends.
 * `kindOf` says what a command run in a folder is, at the time of each call.
 */
export function heavyCommandHooks(
  queue: CommandQueue,
  owner: { taskId: string; sessionId: string },
  kindOf: (command: string, cwd?: string) => HeavyKind | null,
): NonNullable<Options['hooks']> {
  const ended: HookCallback = async (input) => {
    if (input.hook_event_name !== 'PostToolUse' && input.hook_event_name !== 'PostToolUseFailure') return {}
    const room = queue.roomOfCall(owner.sessionId, input.tool_use_id)
    if (!room) return {}
    const background =
      input.hook_event_name === 'PostToolUse'
        ? (input.tool_response as { backgroundTaskId?: unknown } | undefined)?.backgroundTaskId
        : undefined
    const wanted = (input.tool_input as { run_in_background?: unknown } | undefined)?.run_in_background === true
    if (typeof background === 'string' || (wanted && input.hook_event_name === 'PostToolUse'))
      queue.runsAsTask(room, typeof background === 'string' ? background : undefined)
    else queue.release(room)
    return {}
  }
  return {
    PreToolUse: [
      {
        matcher: 'Bash',
        timeout: LONGEST_WAIT_S,
        hooks: [
          async (input, _toolUseId, { signal }) => {
            if (input.hook_event_name !== 'PreToolUse') return {}
            const command = textOf(input.tool_input, 'command')
            const kind = command ? kindOf(command, input.cwd) : null
            if (!command || !kind) return {}
            const description = textOf(input.tool_input, 'description')?.trim().slice(0, 120)
            try {
              const room = await queue.acquire(
                { ...owner, command, toolUseId: input.tool_use_id, ...(description ? { description } : {}) },
                signal,
                laneOf(kind),
              )
              const note = waitedNote(room)
              return note
                ? { hookSpecificOutput: { hookEventName: 'PreToolUse' as const, additionalContext: note } }
                : {}
            } catch {
              return {
                hookSpecificOutput: {
                  hookEventName: 'PreToolUse' as const,
                  permissionDecision: 'deny' as const,
                  permissionDecisionReason: 'Stopped while this heavy command waited for room on the host.',
                },
              }
            }
          },
        ],
      },
    ],
    PostToolUse: [{ matcher: 'Bash', hooks: [ended] }],
    PostToolUseFailure: [{ matcher: 'Bash', hooks: [ended] }],
  }
}
