import type { AgentSettings } from '../types'

/** Settings are equal when every field a person chooses matches once defaults are filled in. */
export function sameAgentSettings(a: AgentSettings, b: AgentSettings): boolean {
  const norm = (s: AgentSettings) =>
    JSON.stringify([
      s.provider,
      s.accountId ?? 'default',
      s.model,
      s.effort ?? null,
      s.serviceTier ?? 'standard',
      s.access,
      s.autoFallback,
    ])
  return norm(a) === norm(b)
}

/** Reasons the host gives an ordinary change, which the line itself already shows. */
const PLAIN_REASONS = ['Changed conversation settings', 'Changed settings — continuing the current request']
/** The line for a change that sends a thread held at a usage limit straight back to work. */
export const RETRY_ON_CHOICE = 'Trying again on your new choice'
/** The line for a change whose new choice is at its own limit: the thread waits for that reset and never moves on. */
export const WAIT_ON_CHOICE = 'Switched — waiting for its limit to reset'
/** Reasons that say a held thread's own change was applied to the waiting turn. */
export const isChoiceRetry = (reason: string): boolean => reason === RETRY_ON_CHOICE || reason === WAIT_ON_CHOICE
/** Why settings changed, when that says more than that they did. */
export const settingsReason = (reason: string): string => (PLAIN_REASONS.includes(reason) ? '' : reason)

/** Whether the person made a change, rather than Ramu at a limit or for a login turned off. */
export const chosenByPerson = (reason: string): boolean => !settingsReason(reason) || isChoiceRetry(reason)

/** Whether a change moved the chat to another login of the same provider. */
export const changedLogin = (settings: AgentSettings, previous: AgentSettings | undefined): boolean =>
  !!previous &&
  previous.provider === settings.provider &&
  (previous.accountId ?? 'default') !== (settings.accountId ?? 'default')

/**
 * Settings changes with nothing said between them read as one: from the first one's earlier settings to the last
 * one's. A change that ends where it began (switching back, trying a login and returning) leaves no line at all, so
 * flipping settings does not stack separators in the conversation.
 */
export function foldSettingsChanges<T>(
  items: readonly T[],
  change: (item: T) => { settings: AgentSettings; previous?: AgentSettings } | null,
  merge: (first: T, last: T) => T,
): T[] {
  const out: T[] = []
  for (const item of items) {
    const now = change(item)
    const before = out.length ? out[out.length - 1]! : undefined
    const earlier = before === undefined ? null : change(before)
    if (!now || !earlier) {
      out.push(item)
      continue
    }
    const merged = merge(before!, item)
    const net = change(merged)
    out.pop()
    if (net?.previous && sameAgentSettings(net.previous, net.settings)) continue
    out.push(merged)
  }
  return out
}

export const sameRoute = (a: AgentSettings, b: AgentSettings) =>
  a.provider === b.provider && a.model === b.model && (a.accountId || 'default') === (b.accountId || 'default')
