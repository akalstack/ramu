/**
 * Whether agents may start subagents: the provider's own (Claude's Agent tool, Codex's subagents) and Ramu's helpers.
 * `auto` leaves it to the provider, `asked` allows them only when the person asks, `off` never.
 */
export const SUBAGENT_MODES = ['auto', 'asked', 'off'] as const
export type SubagentMode = (typeof SUBAGENT_MODES)[number]

/** English keys (also the translation keys) for the setting, shared by desktop and phone. */
export const SUBAGENT_CHOICES: { value: SubagentMode; label: string }[] = [
  { value: 'auto', label: 'Automatic' },
  { value: 'asked', label: 'Only when I ask' },
  { value: 'off', label: 'Off' },
]

/** Why another subagent was held back: the host is low on memory or full, or the login's plan is nearly used up. */
export type SubagentHold = 'memory' | 'plan' | 'room'

/** The line a thread shows when a subagent was held back, as copy keys. */
export const SUBAGENT_HOLD_LINES: Record<SubagentHold, string> = {
  memory: 'Low on memory, so subagents run one at a time here',
  plan: 'Plan almost used up, so subagents run one at a time here',
  room: 'Every agent slot is in use, so helpers run one at a time here',
}
