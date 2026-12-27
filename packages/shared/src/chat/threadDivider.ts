// What happened to a thread (another model, a compaction, another folder) reads as a divider across the conversation,
// while the agent's own work is a row with a mark. Several with nothing between them are one divider. The same on the
// desktop and the phone, and worked out when drawing, so conversations saved before read the same way.
import type { TranslationValues } from '../i18n'
import type { AgentEvent, AgentProvider, AgentSettings } from '../types'
import { folderName } from '@ramu/shared/workspace/hostFolders'
import { compactionCounts, compactionSizes } from '@ramu/shared/chat/compaction'
import { CHOICE_REASONS, chosenByPerson, settingsReason } from '@ramu/shared/chat/settingsChanges'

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

/** Words of a part, after the mark of the provider they name. Read one after the other they are the part's text. */
export interface DividerWord {
  text: string
  provider?: AgentProvider
  /** May be cut in its middle: an earlier value goes `first`, what it is now `last`. Other words always stay whole. */
  cut?: 'first' | 'last'
}

export interface ThreadDivider {
  /** Each thing that happened, the most important first, drawn with ` · ` between them. */
  parts: DividerWord[][]
  /** The whole line as text, for a screen reader and Find. */
  text: string
  /** What does not belong in one line, for the person who opens it: reasons, whole paths, exact sizes. */
  facts: string[]
  /** What the provider kept of the conversation, as Markdown. */
  summary: string
  /** The settings it changed, to go back to, and what they are called. */
  back: { settings: AgentSettings; label: string } | null
}

/** The words may take this much of the width, so a piece of the line stays on both sides. */
export const DIVIDER_SHARE = 0.8

/**
 * How many parts of a line fit in `room`, at least the first, and whether some of it is left out or cut. `more` is what
 * "+2" takes.
 */
export function dividerFit(widths: readonly number[], room: number, dot: number, more: number) {
  const upTo = (count: number) => widths.slice(0, count).reduce((sum, width) => sum + width, dot * (count - 1))
  let count = widths.length
  while (count > 1 && upTo(count) + (count < widths.length ? dot + more : 0) > room) count--
  const left = widths.length - count
  return { count, cut: left > 0 || upTo(count) > room }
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

/** A change that shows no other setting still says what the host did, such as going on without its saved session. */
const tellsWhy = (event: Of<'settings'>) => event.handoff || !!settingsReason(event.reason)

/** Why the host itself moved the thread to other settings, as the few words its line has room for. */
function ownMove({ reason }: Of<'settings'>): { to: 'Switched to {0}' | 'Back to {0}'; why: string } | null {
  if (chosenByPerson(reason)) return null
  if (/has room again/.test(reason)) return { to: 'Back to {0}', why: 'limit reset' }
  if (/login turned off/.test(reason)) return { to: 'Switched to {0}', why: 'login turned off' }
  if (/limit (was )?reached/.test(reason)) return { to: 'Switched to {0}', why: 'limit reached' }
  if (/limit had \d+% left/.test(reason)) return { to: 'Switched to {0}', why: 'limit almost reached' }
  return null
}

/** Reasons that are the same words every time, which the catalog has. */
const FACTS: ReadonlySet<string> = new Set([
  ...CHOICE_REASONS,
  'Its worktree was removed to free up space',
  'Its repository was disconnected',
  'Rewound to before an edited message — the next message continues from the conversation above',
  'Started a fresh session — the last few messages carry over',
])
const REPOSITORY = /^Moved into the new repository (.+)$/s
const FOLDER_REASONS: Record<string, string> = {
  'Its worktree was removed to free up space': 'Worktree removed',
  'Its repository was disconnected': 'Repository disconnected',
  'Made a project again': 'Made a project again',
}

/** What the host did that changed no setting the person sees. */
function hostStep(event: Of<'settings'>, say: Say): { place: boolean; words: DividerWord[] } {
  const repository = REPOSITORY.exec(event.reason)?.[1]
  if (repository) return { place: true, words: phrase('Moved to {0}', { text: repository, cut: 'last' }, say) }
  const folder = FOLDER_REASONS[event.reason]
  if (folder) return { place: true, words: [{ text: say(folder) }] }
  const cause = event.handoffInfo?.cause
  const text =
    cause === 'rewind'
      ? 'Rewound to an earlier message'
      : cause === 'fresh' || cause === 'resume-unavailable'
        ? 'Started a fresh session'
        : event.handoff
          ? 'Context handoff'
          : 'Settings changed'
  return { place: false, words: [{ text: say(text) }] }
}

/** A text with one name in it as words, so only the name is ever cut. */
function phrase(text: string, name: DividerWord, say: Say): DividerWord[] {
  const [before, after] = say(text, { 0: '\u0000' }).split('\u0000')
  return [...(before ? [{ text: before }] : []), name, ...(after ? [{ text: after }] : [])]
}

/** Whether the events leave a divider at all: settings changed and changed back leave none. */
export function dividerShown(events: readonly DividerEvent[]): boolean {
  if (events.some((event) => !isChange(event))) return true
  const net = netChange(events)
  if (!net) return false
  return !net.previous || !looksSame(net.previous, net.next) || (net.changes.length === 1 && tellsWhy(net.last))
}

const ARROW: DividerWord = { text: ' → ' }
const DOT: DividerWord = { text: ' · ' }
const textOf = (words: readonly DividerWord[]) => words.map((word) => word.text).join('')

/** The parts of a settings change, the most important first, and what going back would bring back. */
function changeParts(previous: AgentSettings, next: AgentSettings, names: DividerNames, say: Say) {
  const back: string[] = []
  const facts: string[] = []
  const change = (before: string | null, now: string | null): DividerWord[] => {
    if (!now || before === now) return []
    if (!before) return [{ text: now, cut: 'last' }]
    back.push(before)
    return [{ text: before, cut: 'first' }, ARROW, { text: now, cut: 'last' }]
  }
  const model = names.model(next)
  const sameModel = previous.provider === next.provider && names.model(previous) === model
  const models: DividerWord[] = sameModel
    ? []
    : [
        { text: names.model(previous), provider: previous.provider, cut: 'first' },
        ARROW,
        { text: model, provider: next.provider, cut: 'last' },
      ]
  if (!sameModel) back.push(names.model(previous))
  const login: DividerWord[] = []
  if (previous.provider === next.provider && loginId(previous) !== loginId(next)) {
    const [was, now] = [names.login(previous), names.login(next)]
    // Names can be hidden, and two logins can share one. An email is for the person who opens the line.
    if (was && now && was !== now) {
      if (`${was}${now}`.includes('@')) facts.push(`${was} → ${now}`)
      else login.push(...change(was, now))
    }
    if (!login.length) {
      login.push({ text: say('Login changed') })
      back.push(say('the earlier login'))
    }
  }
  const access = change(names.access(previous), names.access(next))
  const efforts = change(names.effort(previous) || null, names.effort(next) || null)
  // Only the effort changed: the model is named once, before it.
  const effort = !efforts.length
    ? []
    : sameModel
      ? [{ text: model, provider: next.provider, cut: 'first' as const }, DOT, ...efforts]
      : efforts
  const [was, now] = [speed(previous), speed(next)]
  const speeds = sameModel ? change(was && say(was), now && say(now)) : []
  return { parts: { model: models, login, access, effort, speed: speeds }, back, facts }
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
  if (last.state === 'unknown') return say('Compaction ended')
  const done = events.filter((event) => event.state === 'completed')
  const beforeTokens = done[0]!.beforeTokens
  const sizes = compactionSizes({ ...last, ...(beforeTokens === undefined ? {} : { beforeTokens }) })
  const values = sizes && { 0: sizes.before, 1: sizes.after }
  if (!alone) return values ? say('Compacted {0} → {1}', values) : say('Compacted')
  if (last.automatic)
    return values ? say('Compacted automatically · {0} → {1}', values) : say('Compacted automatically')
  return values ? say('Compacted · {0} → {1}', values) : say('Compacted')
}

function compactionFacts(event: Of<'compaction'>, say: Say): string[] {
  if (event.state === 'unknown')
    return event.providerStatus ? [say('The provider said: {0}', { 0: event.providerStatus })] : []
  const { before, after, window } = compactionCounts(event)
  if (event.state !== 'completed' || (event.beforeTokens === undefined && event.afterTokens === undefined)) return []
  const known = (count: string) => (count === 'Not reported' ? say('Not reported') : count)
  return [
    [
      say('{0} → {1} tokens', { 0: known(before), 1: known(after) }),
      ...(window ? [say('Context window: {0} tokens', { 0: window })] : []),
    ].join(' · '),
  ]
}

/** One divider for the events, which have nothing between them; null when they leave nothing to say. */
export function threadDivider(events: readonly DividerEvent[], names: DividerNames, say: Say): ThreadDivider | null {
  if (!dividerShown(events)) return null
  const places: DividerWord[][] = []
  const others: DividerWord[][] = []
  const facts: string[] = []
  const tell = (fact: string) => {
    if (fact && !facts.includes(fact)) facts.push(fact)
  }
  const add = (list: DividerWord[][], words: DividerWord[]) => {
    if (!list.some((known) => textOf(known) === textOf(words))) list.push(words)
  }
  const net = netChange(events)
  let settings: DividerWord[][] = []
  let quieter: DividerWord[][] = []
  let back: ThreadDivider['back'] = null
  if (net && net.previous && !looksSame(net.previous, net.next)) {
    const { parts, back: earlier, facts: more } = changeParts(net.previous, net.next, names, say)
    const move = ownMove(net.last)
    const to = parts.model.at(-1)
    if (move && to) {
      tell(textOf(parts.model))
      parts.model = [...phrase(move.to, to, say), DOT, { text: say(move.why) }]
    } else if (move && parts.login.length) parts.login.push(DOT, { text: say(move.why) })
    more.forEach(tell)
    if (earlier.length) back = { settings: net.previous, label: earlier.join(' · ') }
    settings = [parts.model, parts.login]
    quieter = [parts.access, parts.effort, parts.speed]
  } else if (net && !net.previous) {
    const effort = names.effort(net.next)
    settings = [[{ text: names.model(net.next), provider: net.next.provider, cut: 'last' }]]
    quieter = effort ? [[{ text: effort }]] : []
  } else if (net && net.changes.length === 1) {
    const step = hostStep(net.last, say)
    add(step.place ? places : others, step.words)
  }
  if (net && (!net.previous || !looksSame(net.previous, net.next) || net.changes.length === 1))
    for (const { reason } of net.changes)
      if (!REPOSITORY.test(reason)) tell(FACTS.has(reason) ? say(reason) : settingsReason(reason))
  for (const event of events) {
    if (event.kind === 'settings' && event.movedTo) {
      // The latest is where the thread is now.
      const name = event.movedBranch ?? folderName(event.movedTo)
      places.splice(0, places.length, phrase('Moved to {0}', { text: name, cut: 'last' }, say))
      tell(event.movedTo)
    } else if (event.kind === 'settings' && freshSession(event))
      add(others, [{ text: say('Continued in a fresh session') }])
    else if (event.kind === 'recovery') add(others, [{ text: say('Resumed after restart') }])
    else if (event.kind === 'host-slept') {
      add(others, [{ text: say('Host slept {0}–{1}', { 0: names.time(event.from), 1: names.time(event.to) }) }])
      tell(say('The work went on when it woke.'))
    } else if (event.kind === 'file-restore') {
      add(others, [
        { text: event.fileCount === 1 ? say('Restored 1 file') : say('Restored {0} files', { 0: event.fileCount }) },
      ])
      tell(say('Files as they were before message {0}.', { 0: event.userSeq }))
    }
  }
  const compactions = events.filter((event) => event.kind === 'compaction')
  const before = [...settings, ...places, ...quieter].filter((words) => words.length)
  if (compactions.length) {
    before.push([{ text: compactionWords(compactions, !before.length && !others.length, say) }])
    compactionFacts(compactions.at(-1)!, say).forEach(tell)
  }
  const parts = [...before, ...others]
  if (!parts.length) return null
  const text = parts.map(textOf).join(textOf([DOT]))
  // What the line says already is not worth opening it for.
  return { parts, text, facts: facts.filter((fact) => fact !== text), summary: summaryOf(events), back }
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
