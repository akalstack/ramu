import type { Options } from '@anthropic-ai/claude-agent-sdk'
import { ciWaitRefusal } from '@ramu/shared/ciWaitCommands'

/**
 * Refuses Claude Bash calls that wait or poll on CI (`gh pr checks --watch`, `gh run watch`, `gh event listen`,
 * `sleep >= 30` with CI queries, or loops around them) while `active()` is true — i.e. Ramu follows an open pull
 * request for this session and delivers its check results. When `active()` is false, commands run normally.
 */
export function ciWaitHooks(active: () => boolean = () => false): NonNullable<Options['hooks']> {
  return {
    PreToolUse: [
      {
        matcher: 'Bash',
        hooks: [
          async (input) => {
            if (input.hook_event_name !== 'PreToolUse') return {}
            if (!active()) return {}
            const command = (input.tool_input as { command?: unknown } | undefined)?.command
            const reason = typeof command === 'string' ? ciWaitRefusal(command) : null
            return reason
              ? {
                  hookSpecificOutput: {
                    hookEventName: 'PreToolUse' as const,
                    permissionDecision: 'deny' as const,
                    permissionDecisionReason: reason,
                  },
                }
              : {}
          },
        ],
      },
    ],
  }
}
