import type { Options } from '@anthropic-ai/claude-agent-sdk'
import { ciWaitRefusal } from '@ramu/shared/ciWaitCommands'

/**
 * Refuses Claude Bash calls that wait or poll on CI (`gh pr checks --watch`, `gh run watch`, `gh event listen`,
 * `sleep >= 30` with CI queries, or loops around them) so the agent ends its turn and lets Ramu deliver check results.
 */
export function ciWaitHooks(): NonNullable<Options['hooks']> {
  return {
    PreToolUse: [
      {
        matcher: 'Bash',
        hooks: [
          async (input) => {
            if (input.hook_event_name !== 'PreToolUse') return {}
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
