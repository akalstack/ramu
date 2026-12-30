// What happened to a thread (another model, a compaction, another folder) reads as a divider across the conversation,
// while the agent's own work is a row with a mark. Several with nothing between them are one divider. The same on the
// desktop and the phone, and worked out when drawing, so conversations saved before read the same way.
import type { TranslationValues } from '../i18n'
import type { AgentEvent, AgentProvider, AgentSettings } from '../types'
import { folderName } from '@ramu/shared/workspace/hostFolders'
import { compactionSizes } from '@ramu/shared/chat/compaction'
import { CHOICE_REASONS, WAIT_ON_CHOICE, chosenByPerson, settingsReason } from '@ramu/shared/chat/settingsChanges'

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
  /** A stretch of time, such as "9:00–9:24 AM". */
  range: (from: number, to: number) => string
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
  /** What a part sums up, such as the exact times of several sleeps: on hover on the desktop, by a tap on the phone. */
  details: string[]
  /** An error's own text, or a reason the line has no words for. Never what the line says already. */
  errors: string[]
  /** What the provider kept of the conversation, as Markdown. */
  summary: string
  /** The settings it changed, to go back to, and what they are called. */
  back: { settings: AgentSettings; label: string } | null
}

/** The words may take this much of the width, so a piece of the line stays on both sides. */
export const DIVIDER_SHARE = 0.8

/**
 * How many parts of a line fit in `room`, at least the first, and whether what shows is still cut. `more` is what
 * "+2" takes.
 */
export function dividerFit(widths: readonly number[], room: number, dot: number, more: number) {
  const upTo = (count: number) => widths.slice(0, count).reduce((sum, width) => sum + width, dot * (count - 1))
  let count = widths.length
  while (count > 1 && upTo(count) + (count < widths.length ? dot + more : 0) > room) count--
  const left = count < widths.length ? dot + more : 0
  return { count, cut: upTo(count) + left > room }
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

/** The line for a move the host made by itself to `name`, with why; null for a change the person made. */
function ownMove({ reason }: Of<'settings'>, name: DividerWord, say: Say): DividerWord[] | null {
  if (chosenByPerson(reason)) return null
  if (/has room again/.test(reason)) return phrase('Back to {0} · limit reset', name, say)
  if (/login turned off/.test(reason)) return phrase('Switched to {0} · login turned off', name, say)
  const almost = /limit had \d+% left/.test(reason) && !/usage limit reached/.test(reason)
  if (!almost && !/limit (was )?reached/.test(reason)) return null
  // Which limit it was, as `limitReason` names it: "5-hour", or "Opus weekly" for one model's.
  const [, model, window] =
    /(?:'s |\()(?:([^'()]+) )?(5-hour|weekly|monthly|quota) limit (?:was|had)/.exec(reason) ?? []
  if (!window)
    return phrase(almost ? 'Switched to {0} · limit almost reached' : 'Switched to {0} · limit reached', name, say)
  return phrase(
    almost ? 'Switched to {0} · {1} limit almost reached' : 'Switched to {0} · {1} limit reached',
    name,
    say,
    model ? `${say(window)} ${model}` : say(window),
  )
}

const REPOSITORY = /^Moved into the new repository (.+)$/s
const FOLDER_REASONS: Record<string, string> = {
  'Its worktree was removed to free up space': 'Worktree removed',
  'Its repository was disconnected': 'Repository disconnected',
  'Made a project again': 'Made a project again',
}

/** What the host did that changed no setting the person sees. */
function hostStep(event: Of<'settings'>, say: Say): { place: boolean; words: DividerWord[]; error?: string } {
  const repository = REPOSITORY.exec(event.reason)?.[1]
  if (repository) return { place: true, words: phrase('Moved to {0}', { text: repository, cut: 'last' }, say) }
  const folder = FOLDER_REASONS[event.reason]
  if (folder) return { place: true, words: [{ text: say(folder) }] }
  if (CHOICE_REASONS.includes(event.reason)) return { place: false, words: [{ text: say(event.reason) }] }
  const cause = event.handoffInfo?.cause
  const text =
    cause === 'rewind'
      ? 'Rewound to an earlier message'
      : cause === 'fresh'
        ? 'Started a fresh session'
        : cause === 'resume-unavailable'
          ? 'Saved session lost · started a fresh one'
          : event.handoff
            ? 'Context handoff'
            : 'Settings changed'
  const told =
    cause === 'rewind' || cause === 'fresh' || cause === 'resume-unavailable' ? '' : settingsReason(event.reason)
  return { place: false, words: [{ text: say(text) }], ...(told ? { error: told } : {}) }
}

/** A text with one name in it as words, so only the name is ever cut. */
function phrase(text: string, name: DividerWord, say: Say, more = ''): DividerWord[] {
  const [before, after] = say(text, { 0: '\u0000', 1: more }).split('\u0000')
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
    // Names can be hidden, and two logins can share one. An email is too much for a line.
    if (was && now && was !== now && !`${was}${now}`.includes('@')) login.push(...change(was, now))
    else {
      login.push({ text: say('Login changed') })
      back.push(say('the earlier login'))
    }
  }
  const access: DividerWord[] = []
  if (names.access(previous) !== names.access(next)) {
    access.push(...phrase('Access: {0}', { text: names.access(next), cut: 'last' }, say))
    back.push(names.access(previous))
  }
  const efforts = change(names.effort(previous) || null, names.effort(next) || null)
  // Only the effort changed: the model is named once, before it.
  const effort = !efforts.length
    ? []
    : sameModel
      ? [{ text: model, provider: next.provider, cut: 'first' as const }, DOT, ...efforts]
      : efforts
  const [was, now] = [speed(previous), speed(next)]
  const speeds = sameModel ? change(was && say(was), now && say(now)) : []
  return { parts: { model: models, login, access, effort, speed: speeds }, back }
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

/**
 * A wake this short between two sleeps is the computer's own upkeep. The host reads its clock every half minute, so a
 * wake of about a minute is measured as a little more than one.
 */
const BRIEF_WAKE_MS = 75_000

/** The sleeps from an event on, with nothing else between them. One after only a brief wake carries the last one on. */
function sleepsFrom(events: readonly DividerEvent[], start: number) {
  const sleeps: { from: number; to: number }[] = []
  for (const event of events.slice(start)) {
    if (event.kind !== 'host-slept') break
    const last = sleeps.at(-1)
    if (last && event.from - last.to <= BRIEF_WAKE_MS) last.to = Math.max(last.to, event.to)
    else sleeps.push({ from: event.from, to: event.to })
  }
  return sleeps
}

/** One divider for the events, which have nothing between them; null when they leave nothing to say. */
export function threadDivider(events: readonly DividerEvent[], names: DividerNames, say: Say): ThreadDivider | null {
  if (!dividerShown(events)) return null
  const places: DividerWord[][] = []
  const others: DividerWord[][] = []
  const details: string[] = []
  const errors: string[] = []
  const tell = (error: string) => {
    if (error && !errors.includes(error)) errors.push(error)
  }
  const add = (list: DividerWord[][], words: DividerWord[]) => {
    if (!list.some((known) => textOf(known) === textOf(words))) list.push(words)
  }
  const net = netChange(events)
  let settings: DividerWord[][] = []
  let quieter: DividerWord[][] = []
  let back: ThreadDivider['back'] = null
  if (net && net.previous && !looksSame(net.previous, net.next)) {
    const { parts, back: earlier } = changeParts(net.previous, net.next, names, say)
    // The model says more than the login it runs on.
    const moved = parts.model.length ? parts.model : parts.login
    const name = moved.at(-1)
    const own = name && ownMove(net.last, name.cut ? name : { text: say('another login') }, say)
    if (own) moved.splice(0, moved.length, ...own)
    else if (moved.length && net.last.reason === WAIT_ON_CHOICE) moved.push(DOT, { text: say('waits for its limit') })
    else if (!chosenByPerson(net.last.reason)) tell(net.last.reason)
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
    tell(step.error ?? '')
  }
  events.forEach((event, index) => {
    if (event.kind === 'settings' && event.movedTo) {
      // The latest is where the thread is now.
      const name = event.movedBranch ?? folderName(event.movedTo)
      places.splice(0, places.length, phrase('Moved to {0}', { text: name, cut: 'last' }, say))
    } else if (event.kind === 'settings' && freshSession(event))
      add(others, [{ text: say('Continued in a fresh session') }])
    else if (event.kind === 'recovery') add(others, [{ text: say('Resumed after restart') }])
    else if (event.kind === 'host-slept') {
      // The first of a run says it for all of them.
      if (events[index - 1]?.kind === 'host-slept') return
      const sleeps = sleepsFrom(events, index)
      const whole = names.range(sleeps[0]!.from, sleeps.at(-1)!.to)
      if (sleeps.length === 1) return add(others, [{ text: say('Host slept {0}', { 0: whole }) }])
      add(others, [{ text: say('Host slept {0} times, {1}', { 0: sleeps.length, 1: whole }) }])
      details.push(...sleeps.map(({ from, to }) => names.range(from, to)))
    }
  })
  const restores = events.filter((event) => event.kind === 'file-restore')
  const restored = restores.map(({ fileCount }) =>
    fileCount === 1 ? say('Restored 1 file') : say('Restored {0} files', { 0: fileCount }),
  )
  if (new Set(restored).size > 1) {
    add(others, [{ text: say('Restored files {0} times', { 0: restored.length }) }])
    details.push(...restored)
  } else if (restored.length) add(others, [{ text: restored[0]! }])
  const compactions = events.filter((event) => event.kind === 'compaction')
  const before = [...settings, ...places, ...quieter].filter((words) => words.length)
  if (compactions.length) {
    before.push([{ text: compactionWords(compactions, !before.length && !others.length, say) }])
    tell(compactions.at(-1)!.error ?? '')
  }
  const parts = [...before, ...others]
  if (!parts.length) return null
  const text = parts.map(textOf).join(textOf([DOT]))
  return { parts, text, details, errors, summary: summaryOf(events), back }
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
