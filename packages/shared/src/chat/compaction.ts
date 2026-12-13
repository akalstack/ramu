import type { AgentEvent, MessageOrigin } from '../types'

type Compaction = Extract<AgentEvent, { kind: 'compaction' }>
const tokens = (value?: number): string | null => {
  if (value === undefined || !Number.isFinite(value) || value < 0) return null
  return value >= 1000 ? `${Number((value / 1000).toFixed(1))}K` : String(Math.round(value))
}
export function compactionLabel(event: Compaction): string {
  if (event.state === 'started') return 'Compacting context…'
  if (event.state === 'failed') return 'Compaction failed'
  if (event.state === 'cancelled') return 'Compaction cancelled'
  if (event.state === 'unknown') return `Compaction · ${event.providerStatus ?? 'Unknown status'}`
  const before = tokens(event.beforeTokens),
    after = tokens(event.afterTokens)
  return before && after
    ? `Compacted context ${before} → ${after} tokens`
    : before
      ? `Compacted context · ${before} tokens before`
      : after
        ? `Compacted context · ${after} tokens after`
        : 'Compacted context'
}
/** Ramu's own `/compact` for an idle thread: shown only as the compaction divider it leads to, marked automatic. */
export const automaticCompactionOrigin = (from: MessageOrigin | undefined): boolean =>
  from?.kind === 'ramu' && from.compaction === true

export function isCompacting(events: AgentEvent[]): boolean {
  const last = events.findLast(
    (event) => !event.agentId && ['compaction', 'result', 'error', 'settings'].includes(event.kind),
  )
  return last?.kind === 'compaction' && last.state === 'started'
}

/** `970K → 23K`: both sizes, short enough for one line on a phone. Null unless the provider reported both. */
export function compactionSizes(event: Compaction): { before: string; after: string } | null {
  const size = (value?: number) =>
    value === undefined || !Number.isFinite(value) || value < 0
      ? null
      : value < 1000
        ? String(Math.round(value))
        : contextTokensShort(value)
  const before = size(event.beforeTokens),
    after = size(event.afterTokens)
  return before !== null && after !== null ? { before, after } : null
}

/** Exact provider counts, for the line's tooltip; missing data stays visibly unknown. */
export function compactionCounts(event: Compaction): { before: string; after: string; window: string | null } {
  const count = (value?: number) =>
    value !== undefined && Number.isFinite(value) && value >= 0 ? Math.round(value).toLocaleString('en-US') : null
  return {
    before: count(event.beforeTokens) ?? 'Not reported',
    after: count(event.afterTokens) ?? 'Not reported',
    window: count(event.contextWindow),
  }
}

/**
 * The prompt-cache lifetime one Claude reply wrote, from its usage: 1 hour on subscriptions, 5 minutes on API keys.
 * Undefined when the reply wrote no cache entry (it was read fully from cache, or caching was off).
 */
export function promptCacheTtlMs(
  cacheCreation:
    { ephemeral_1h_input_tokens?: number | null; ephemeral_5m_input_tokens?: number | null } | null | undefined,
): number | undefined {
  if ((cacheCreation?.ephemeral_1h_input_tokens ?? 0) > 0) return 60 * 60_000
  if ((cacheCreation?.ephemeral_5m_input_tokens ?? 0) > 0) return 5 * 60_000
  return undefined
}

/** `240K`, `1.2M`: a context size short enough for a composer chip. */
export function contextTokensShort(value: number): string {
  const n = Number.isFinite(value) && value > 0 ? value : 0
  return n >= 1_000_000 ? `${Number((n / 1_000_000).toFixed(1))}M` : `${Math.round(n / 1000)}K`
}
