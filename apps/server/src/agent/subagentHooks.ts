import type { HookCallback, Options } from '@anthropic-ai/claude-agent-sdk'
import type { SubagentGate } from '../background/subagentGate'
import type { AgentSettings } from '@ramu/shared/types'

/** Claude's tools that start agents: one subagent (Agent, formerly Task) or a script of many (Workflow). */
export const SUBAGENT_TOOLS = ['Agent', 'Task', 'Workflow']

/** Asks the gate before Claude starts a subagent; a refused call returns the reason to the agent at once. */
export function subagentHooks(
  gate: SubagentGate,
  owner: { taskId: string; sessionId: string },
  settings: () => AgentSettings,
): NonNullable<Options['hooks']> {
  const matcher = SUBAGENT_TOOLS.join('|')
  const ended: HookCallback = async (input) => {
    if (input.hook_event_name === 'PostToolUse' || input.hook_event_name === 'PostToolUseFailure')
      gate.ended(input.tool_use_id)
    return {}
  }
  return {
    PreToolUse: [
      {
        matcher,
        hooks: [
          async (input) => {
            if (input.hook_event_name !== 'PreToolUse') return {}
            const refused = gate.admit({
              ...owner,
              settings: settings(),
              callId: input.tool_use_id,
              ...(input.tool_name === 'Workflow' ? { many: true } : {}),
            })
            return refused
              ? {
                  hookSpecificOutput: {
                    hookEventName: 'PreToolUse' as const,
                    permissionDecision: 'deny' as const,
                    permissionDecisionReason: refused.reason,
                  },
                }
              : {}
          },
        ],
      },
    ],
    PostToolUse: [{ matcher, hooks: [ended] }],
    PostToolUseFailure: [{ matcher, hooks: [ended] }],
  }
}
