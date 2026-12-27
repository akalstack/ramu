// What happened to a thread (another model, a compaction, another folder) reads as a divider across the conversation,
// while the agent's own work is a row with a mark. Several with nothing between them are one divider. The same on the
// desktop and the phone, and worked out when drawing, so conversations saved before read the same way.
import type { TranslationValues } from '../i18n'
import type { AgentEvent, AgentProvider, AgentSettings } from '../types'
import { folderName } from '@ramu/shared/workspace/hostFolders'
import { compactionCounts, compactionSizes } from '@ramu/shared/chat/compaction'
import { CHOICE_REASONS, settingsReason } from '@ramu/shared/chat/settingsChanges'

type Say = (text: string, values?: TranslationValues) => string
type Of<K extends AgentEvent['kind']> = Extract<AgentEvent, { kind: K }>
export type DividerEvent = Of<'settings' | 'compaction' | 'recovery' | 'host-slept' | 'file-restore'>

/** Names as the app shows them, since each knows its own models and logins. */
export interface DividerNames {
  model: (settings: AgentSettings) => string
  /** The effort's name, empty for a model without one. */
  effort: (settings: AgentSettings) => string
  /** Null where the app does not name logins, as with only one. */
  login: (settings: AgentSettings) => string | null
  access: (settings: AgentSettings) => string
  time: (at: number) => string
}

/** A few words, after the mark of the provider they name. */
export interface DividerWord {
  text: string
  provider?: AgentProvider
}

export interface ThreadDivider {
  /** Each thing that changed, drawn with a dot between them. */
  parts: DividerWord[][]
  /** The whole line as text, for a screen reader, a tooltip and Find. */
  text: string
  /** The exact sizes of a compaction, for a tooltip. */
  exact: string | null
  /** Why it happened, for the person who opens it. */
  facts: string[]
  /** What the provider kept of the conversation, as Markdown. */
  summary: string
  /** The settings it changed, to go back to, and what they are called. */
  back: { settings: AgentSettings; label: string } | null
}

/** The event as something that happened to the thread, or null when it is anything else or the person has to act on it. */
export function dividerEvent(event: AgentEvent): DividerEvent | null {
  if (event.kind === 'compaction') return event.state === 'started' || event.state === 'failed' ? null : event
  if (event.kind === 'recovery') return event.setupOmissions ? null : event
  return event.kind === 'settings' || event.kind === 'host-slept' || event.kind === 'file-restore' ? event : null
}

const freshSession = (event: Of<'settings'>) => event.handoffInfo?.cause === 'continued'
const isChange = (event: DividerEvent): event is Of<'settings'> =>
  event.kind === 'settings' && !event.movedTo && !freshSession(event)

/** Codex always names its speed; Claude only when the thread runs in fast mode, which most of its models lack. */
function speed(settings: AgentSettings): string | null {
  const fast = settings.serviceTier === 'fast'
  if (settings.provider === 'codex') return fast ? 'Fast' : 'Standard'
  return settings.provider === 'claude-code' && fast ? 'Fast' : null
}

const loginId = (settings: AgentSettings) => settings.accountId ?? 'default'

/** What the settings changes among the events come to: from the first one's earlier settings to the last one's. */
function netChange(events: readonly DividerEvent[]) {
  const changes = events.filter(isChange)
  const last = changes.at(-1)
  return last ? { changes, last, next: last.settings, previous: changes[0]!.previous } : null
}

/** Whether what the person sees of two settings is the same. */
const looksSame = (a: AgentSettings, b: AgentSettings) =>
  a.provider === b.provider &&
  loginId(a) === loginId(b) &&
  a.model === b.model &&
  (a.effort ?? null) === (b.effort ?? null) &&
  (a.serviceTier ?? 'standard') === (b.serviceTier ?? 'standard') &&
  a.access === b.access

/** A change that shows no other setting still says why the host made it, such as a session it could not resume. */
const tellsWhy = (event: Of<'settings'>) => event.handoff || !!settingsReason(event.reason)

/** Whether the events leave a divider at all: settings changed and changed back leave none. */
export function dividerShown(events: readonly DividerEvent[]): boolean {
  if (events.some((event) => !isChange(event))) return true
  const net = netChange(events)
  if (!net) return false
  return !net.previous || !looksSame(net.previous, net.next) || (net.changes.length === 1 && tellsWhy(net.last))
}

/** The parts of a settings change, and what going back would bring back. */
function changeParts(previous: AgentSettings, next: AgentSettings, names: DividerNames, say: Say) {
  const parts: DividerWord[][] = []
  const back: string[] = []
  const change = (before: string | null, now: string | null, mark?: DividerWord) => {
    if (!now || before === now) return
    if (mark) parts.push([mark])
    parts.push([{ text: before ? `${before} → ${now}` : now }])
    if (before) back.push(before)
  }
  const model = names.model(next)
  const before = names.model(previous)
  const sameModel = previous.provider === next.provider && before === model
  if (!sameModel) {
    parts.push([{ text: before, provider: previous.provider }, { text: '→' }, { text: model, provider: next.provider }])
    back.push(before)
  }
  // Only the effort changed: the model is named once, before it.
  change(
    names.effort(previous) || null,
    names.effort(next) || null,
    sameModel ? { text: model, provider: next.provider } : undefined,
  )
  const [was, now] = [speed(previous), speed(next)]
  if (sameModel) change(was && say(was), now && say(now))
  if (previous.provider === next.provider && loginId(previous) !== loginId(next)) {
    const login = names.login(next)
    // Names can be hidden, and two logins can share one.
    if (login && login !== names.login(previous)) change(names.login(previous), login)
    else {
      parts.push([{ text: say('Login changed') }])
      back.push(say('the earlier login'))
    }
  }
  change(names.access(previous), names.access(next))
  return { parts, back }
}

/** What the last of the thread's own compactions kept, as Markdown; providers that keep it to themselves leave none. */
function summaryOf(events: readonly DividerEvent[]): string {
  const last = events.findLast((event) => event.kind === 'compaction')
  return (last?.summary ?? [])
    .flatMap((content) => (content.type === 'text' ? [content.text] : []))
    .join('\n\n')
    .trim()
}

function compactionWords(events: readonly Of<'compaction'>[], alone: boolean, say: Say): string {
  const last = events.at(-1)!
  if (last.state === 'cancelled') return say('Compaction cancelled')
  if (last.state === 'unknown') return say('Compaction · {0}', { 0: last.providerStatus ?? say('Unknown status') })
  const done = events.filter((event) => event.state === 'completed')
  const beforeTokens = done[0]!.beforeTokens
  const sizes = compactionSizes({ ...last, ...(beforeTokens === undefined ? {} : { beforeTokens }) })
  const values = sizes && { 0: sizes.before, 1: sizes.after }
  if (!alone) return values ? say('Compacted {0} → {1}', values) : say('Compacted')
  if (last.automatic)
    return values ? say('Compacted automatically · {0} → {1}', values) : say('Compacted automatically')
  return values ? say('Compacted · {0} → {1}', values) : say('Compacted')
}

function exactSizes(event: Of<'compaction'> | undefined, say: Say): string | null {
  if (event?.state !== 'completed') return null
  const { before, after, window } = compactionCounts(event)
  const known = (count: string) => (count === 'Not reported' ? say('Not reported') : count)
  return [
    say('{0} → {1} tokens', { 0: known(before), 1: known(after) }),
    ...(window ? [say('Context window: {0} tokens', { 0: window })] : []),
  ].join(' · ')
}

const otherWords = (event: DividerEvent, names: DividerNames, say: Say): string => {
  switch (event.kind) {
    case 'recovery':
      return say('Resumed after restart')
    case 'host-slept':
      return say('The host slept {0}–{1} · work went on when it woke', {
        0: names.time(event.from),
        1: names.time(event.to),
      })
    case 'file-restore':
      return say('Restored {0} files · message {1} onward', { 0: event.fileCount, 1: event.userSeq })
    case 'settings':
      return event.movedTo ? say('Moved to {0}', { 0: folderName(event.movedTo) }) : say('Continued in a fresh session')
    case 'compaction':
      return ''
  }
}

/** One divider for the events, which have nothing between them; null when they leave nothing to say. */
export function threadDivider(events: readonly DividerEvent[], names: DividerNames, say: Say): ThreadDivider | null {
  if (!dividerShown(events)) return null
  const net = netChange(events)
  const parts: DividerWord[][] = []
  const facts: string[] = []
  let back: ThreadDivider['back'] = null
  const changed = !!net && (!net.previous || !looksSame(net.previous, net.next))
  if (net && changed) {
    if (net.previous) {
      const change = changeParts(net.previous, net.next, names, say)
      parts.push(...change.parts)
      if (change.back.length) back = { settings: net.previous, label: change.back.join(' · ') }
    } else {
      const effort = names.effort(net.next)
      parts.push(
        [{ text: names.model(net.next), provider: net.next.provider }],
        ...(effort ? [[{ text: effort }]] : []),
      )
    }
  }
  if (net && (changed || net.changes.length === 1)) {
    if (!parts.length && net.last.handoff) parts.push([{ text: say('Context handoff') }])
    for (const { reason } of net.changes) {
      const why = settingsReason(reason) && (CHOICE_REASONS.includes(reason) ? say(reason) : reason)
      if (why && !facts.includes(why)) facts.push(why)
    }
    // Nothing else to show for it: the reason is the line.
    if (!parts.length && facts.length) parts.push([{ text: facts.shift()! }])
  }
  const compactions = events.filter((event) => event.kind === 'compaction')
  const others = [
    ...new Set(
      events
        .filter((event) => !isChange(event) && event.kind !== 'compaction')
        .map((event) => otherWords(event, names, say)),
    ),
  ]
  parts.push(...others.map((text) => [{ text }]))
  if (compactions.length) parts.push([{ text: compactionWords(compactions, !parts.length, say) }])
  for (const event of events) if (event.kind === 'settings' && event.movedTo) facts.push(event.movedTo)
  if (!parts.length) return null
  const text = parts.map((words) => words.map((word) => word.text).join(' ')).join(' · ')
  return { parts, text, exact: exactSizes(compactions.at(-1), say), facts, summary: summaryOf(events), back }
}

/**
 * The compactions in the middle of a turn's work, which fold with it: the agent went on after them. One after its last
 * step (an idle thread, or the person's own /compact) closes the turn and stays in view.
 */
export function compactionsAtWork<T>(
  items: readonly T[],
  is: { compaction: (item: T) => boolean; work: (item: T) => boolean },
): Set<T> {
  const last = items.findLastIndex(is.work)
  return new Set(items.slice(0, Math.max(0, last)).filter(is.compaction))
}

/** The rows without the settings changed before anything was said: the conversation starts on them. */
export function withoutOpeningChanges<T>(
  rows: readonly T[],
  eventsOf: (row: T) => readonly DividerEvent[] | null,
): T[] {
  const first = rows.findIndex((row) => eventsOf(row) === null)
  const opening = first < 0 ? rows : rows.slice(0, first)
  const quiet = (row: T) =>
    !!eventsOf(row)!.length && eventsOf(row)!.every((event) => isChange(event) && !needsAccess(event))
  return [...opening.filter((row) => !quiet(row)), ...(first < 0 ? [] : rows.slice(first))]
}

/** Whether a change left connections or tools the person has to look at, which a row under the divider says. */
export const needsAccess = (event: DividerEvent): boolean =>
  event.kind === 'settings' && !!(event.mcpAttention?.length || event.setupOmissions?.length)
