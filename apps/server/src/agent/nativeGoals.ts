// The provider-side half of native goals: what each provider's own /goal loop reports, read into one shape.
import type { NativeGoalReport } from './agentRunner'

type Wire = Record<string, unknown>

const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined)
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined)

/** Reports each change of a provider's goal to whoever listens; a listener that throws never stops the others. */
export class GoalReports {
  private readonly listeners = new Set<(report: NativeGoalReport | null) => void>()
  add(listener: (report: NativeGoalReport | null) => void): void {
    this.listeners.add(listener)
  }
  send(report: NativeGoalReport | null): void {
    for (const listener of this.listeners)
      try {
        listener(report)
      } catch {
        // A listener's failure is its own; the provider's event stream goes on.
      }
  }
}

const CODEX_STATUS: Record<string, NativeGoalReport['status']> = {
  active: 'active',
  paused: 'paused',
  blocked: 'blocked',
  usageLimited: 'usage',
  budgetLimited: 'limited',
  complete: 'complete',
}

/** A Codex app-server `ThreadGoal` (from `thread/goal/get`, `set` or `updated`); null when it is not one. */
export function codexGoalReport(goal: unknown): NativeGoalReport | null {
  if (!goal || typeof goal !== 'object') return null
  const g = goal as Wire
  const status = CODEX_STATUS[String(g.status)]
  const objective = text(g.objective)
  if (!status || !objective) return null
  const tokens = num(g.tokensUsed),
    seconds = num(g.timeUsedSeconds)
  return {
    objective,
    status,
    ...(tokens !== undefined ? { tokens } : {}),
    ...(seconds !== undefined ? { seconds } : {}),
  }
}

/** OpenCode's `Goal.State` (from `opencode.goal.get` or its `changed` event); null when it is not one. */
export function openCodeGoalReport(goal: unknown): NativeGoalReport | null {
  if (!goal || typeof goal !== 'object') return null
  const g = goal as Wire
  const status =
    g.status === 'active' ? 'active' : g.status === 'paused' ? 'paused' : g.status === 'complete' ? 'complete' : null
  const objective = text(g.objective)
  if (!status || !objective) return null
  const rounds = num(g.rounds),
    reason = text(g.reason)
  return { objective, status, ...(rounds !== undefined ? { rounds } : {}), ...(reason ? { reason } : {}) }
}

/** The first Claude Code release whose `/goal` runs through the Agent SDK's stream-json input. */
export const CLAUDE_GOAL_VERSION = '2.1.139'

/** Whether a Claude Code version (as its init message reports it) has `/goal` through the SDK. */
export function claudeHasGoals(version: string | undefined): boolean {
  const parts = /^(\d+)\.(\d+)\.(\d+)/.exec(version ?? '')
  if (!parts) return false
  const have = parts.slice(1).map(Number)
  const need = CLAUDE_GOAL_VERSION.split('.').map(Number)
  for (let i = 0; i < 3; i++) if (have[i] !== need[i]) return have[i]! > need[i]!
  return true
}

/**
 * What one Claude Code message says about its `/goal`. Claude Code writes the goal's changes into the transcript: the
 * command's own output ("Goal set: …", "Goal cleared: …") as a synthetic assistant message, and each time its evaluator
 * finds the condition unmet a synthetic user message ("Stop hook feedback:\n[condition]: reason") that sends the agent
 * back to work. A met condition clears itself and the turn ends, so the turn's result says it is done.
 */
export type ClaudeGoalSignal =
  | { kind: 'set'; condition: string }
  | { kind: 'cleared' }
  | { kind: 'status' }
  | { kind: 'unmet'; condition: string; reason: string }
  | { kind: 'active'; condition: string; rounds: number; reason?: string }

const blocksText = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content
          .map((block) =>
            block && typeof block === 'object' && (block as Wire).type === 'text'
              ? String((block as Wire).text ?? '')
              : '',
          )
          .join('\n')
      : ''

export function claudeGoalSignal(message: unknown): ClaudeGoalSignal | null {
  if (!message || typeof message !== 'object') return null
  const m = message as Wire
  // Some builds stream the goal itself (`active_goal`), which says everything the transcript messages do.
  if (m.type === 'active_goal') {
    const value = m.value as Wire | null
    if (!value) return { kind: 'cleared' }
    const condition = text(value.condition)
    if (!condition) return null
    const reason = text(value.last_reason)
    return { kind: 'active', condition, rounds: num(value.iterations) ?? 0, ...(reason ? { reason } : {}) }
  }
  const run = m.local_command_run as Wire | undefined
  if (m.type === 'assistant' && run && run.command === 'goal') {
    const said = blocksText((m.message as Wire | undefined)?.content).trim()
    const set = /^Goal set:\s*([\s\S]+)$/.exec(said)
    if (set) return { kind: 'set', condition: set[1]!.trim() }
    if (/^Goal cleared\b/.test(said)) return { kind: 'cleared' }
    // `/goal` with no condition, or a refusal: nothing changed.
    return { kind: 'status' }
  }
  if (m.type === 'user' && m.isSynthetic) {
    const said = blocksText((m.message as Wire | undefined)?.content)
    const unmet = /^Stop hook feedback:\s*\n\[([\s\S]+?)\]:\s*([\s\S]*)$/.exec(said.trim())
    if (unmet) return { kind: 'unmet', condition: unmet[1]!.trim(), reason: unmet[2]!.trim() }
  }
  return null
}
