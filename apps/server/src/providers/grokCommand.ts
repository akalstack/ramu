import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { TurnTokens } from '@ramu/shared/types'
import type { NativeGoalReport } from '../agent/agentRunner'

/**
 * The second way to connect to Grok Build: its `grok` command as an ACP server, for accounts its SDK turns away. A
 * login uses it only when the person chose to sign in that way and that sign-in is there; every other login keeps the
 * SDK, so an abandoned `grok login` or a `grok logout` leaves the login as it was.
 */
type Wire = Record<string, any>

/** Set in a login's environment when it connects through the `grok` command. */
export const GROK_COMMAND_ENV = 'RAMU_GROK_COMMAND'
export const usesGrokCommand = (env: NodeJS.ProcessEnv) => env[GROK_COMMAND_ENV] === '1'

const picksFile = (accountsRoot: string) => join(accountsRoot, 'cursor', 'grok-command.json')
function picks(accountsRoot: string): string[] {
  try {
    const saved: unknown = JSON.parse(readFileSync(picksFile(accountsRoot), 'utf8'))
    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}
export const grokCommandChosen = (accountsRoot: string, accountId: string) => picks(accountsRoot).includes(accountId)
export function chooseGrokCommand(accountsRoot: string, accountId: string, on: boolean): void {
  const before = picks(accountsRoot)
  if (before.includes(accountId) === on) return
  const file = picksFile(accountsRoot)
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  writeFileSync(file, JSON.stringify(on ? [...before, accountId] : before.filter((id) => id !== accountId)), {
    mode: 0o600,
  })
}

/** Who `grok login` signed in, from the command's own login file; null when nobody is. */
export function grokLogin(env: NodeJS.ProcessEnv): { email?: string; accountKey?: string } | null {
  try {
    const saved = JSON.parse(readFileSync(join(env.GROK_HOME || join(homedir(), '.grok'), 'auth.json'), 'utf8')) as Wire
    const session = Object.values(saved).find((entry) => entry && typeof entry === 'object' && (entry as Wire).key)
    if (!session) return null
    const { email, user_id: user } = session as Wire
    return {
      ...(typeof email === 'string' && email ? { email } : {}),
      ...(typeof user === 'string' && user ? { accountKey: user } : {}),
    }
  } catch {
    return null
  }
}

/** The command calls every MCP tool through its `use_tool`; this is the call it stands for, named as other runtimes do. */
export function grokToolCall(call: Wire): Wire {
  if (call._meta?.['x.ai/tool']?.name !== 'use_tool' || typeof call.rawInput?.tool_name !== 'string') return call
  const output = call.rawOutput?.output?.OkayOutput
  return {
    ...call,
    name: `mcp__${call.rawInput.tool_name}`,
    rawInput: call.rawInput.tool_input ?? {},
    ...(typeof output === 'string' ? { rawOutput: output } : {}),
  }
}

/** A turn's tokens from the command's `_meta.usage`, whose input already counts the cached reads. */
export function grokTurnTokens(usage: unknown): TurnTokens | null {
  if (!usage || typeof usage !== 'object') return null
  const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null)
  const { inputTokens, outputTokens, cachedReadTokens, cacheCreationTokens } = usage as Wire
  const input = count(inputTokens),
    output = count(outputTokens)
  if (input === null || output === null) return null
  return { input, output, cacheRead: count(cachedReadTokens) ?? 0, cacheWrite: count(cacheCreationTokens) ?? 0 }
}

/** How full the context is after a turn, from the reply and the model's own window; null when either is missing. */
export function grokContext(session: Wire, reply: Wire): { used: number; max: number } | null {
  const used = reply._meta?.totalTokens
  const max = (session.models?.availableModels ?? []).find((m: Wire) => m.modelId === reply._meta?.modelId)?._meta
    ?.totalContextTokens
  return Number.isFinite(used) && Number.isFinite(max) && used >= 0 && max > 0 ? { used, max } : null
}

/** The command's `goal_updated` as Ramu's goal report; its several pauses (person, no progress, back-off) are one here. */
export function grokGoalReport(update: Wire): NativeGoalReport | null {
  if (update.sessionUpdate !== 'goal_updated' || typeof update.objective !== 'string') return null
  const status = String(update.status ?? '')
  return {
    objective: update.objective,
    status:
      status === 'complete'
        ? 'complete'
        : status === 'blocked'
          ? 'blocked'
          : status === 'budget_limited'
            ? 'limited'
            : status === 'active'
              ? 'active'
              : 'paused',
    ...(Number.isFinite(update.tokens_used) ? { tokens: update.tokens_used } : {}),
    ...(Number.isFinite(update.elapsed_ms) ? { seconds: Math.round(update.elapsed_ms / 1000) } : {}),
  }
}
