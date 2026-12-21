// What a started thread that has not begun says about a usage limit, the same on the desktop and the phone: what holds
// it, the login the person can move it to in one press, and where a limit already moved it.
import type { AgentProvider, Task, UsageReading } from '../types'
import type { TranslationValues } from '../i18n'
import { providerName } from '../providers/providers'
import type { BulkModelChoice, BulkModelItemRequest } from './bulkModelChange'
import { limitedStartNote } from './threadStatus'

type LimitWindow = Pick<UsageReading, 'window' | 'scope'>

/** The usage limit a thread waits on before its agent has done anything. */
export interface StartLimit {
  /** The model and login it would start on, which are at the limit. */
  on: BulkModelChoice & { accountId: string }
  /** When it lifts; null when the provider did not say. */
  until: number | null
  /** Which limit it is; absent when the provider only refused the thread. */
  limit?: LimitWindow
  /**
   * Another login of the same provider that has room. Ramu never takes it by itself, since going
   * from one subscription to the next at a limit is the person's choice: a client offers it as a button.
   */
  moveTo?: string
  /** No row of the fallback order can ever take over on this host, so the person needs to choose one. */
  noFallback?: true
}

/** Where a usage limit moved a thread before its agent did anything. */
export interface StartMove {
  from: { provider: AgentProvider; accountId: string }
  to: { provider: AgentProvider; accountId: string }
  limit?: LimitWindow
}

/** English catalog text with its values. */
export interface StartLine {
  text: string
  values?: TranslationValues
}

/**
 * Why the thread waits: until when, where a button can move it, else the whole story (which provider's limit and when it
 * resets). `window` names the limit and `resets` its time, both already in the reader's words.
 */
export function startLimitLine(limit: StartLimit, window: string | null, resets: string | null): StartLine {
  if (limit.moveTo)
    return resets ? { text: 'At its limit until {0}', values: { 0: resets } } : { text: 'At its usage limit' }
  if (window) return limitedStartNote({ provider: limit.on.provider }, undefined, window, resets)[0]!
  const name = providerName(limit.on.provider)
  return resets
    ? { text: '{0} usage limit reached, resets {1}', values: { 0: name, 1: resets } }
    : { text: '{0} usage limit reached', values: { 0: name } }
}

/** Where a limit moved the thread and why; `login` names the login it is on now, where names
 * may show; one on another provider is named by that. */
export function startMoveLine(move: StartMove, window: string | null, login: string | null): StartLine {
  const from = providerName(move.from.provider)
  const why = window
    ? { text: '{1} {2} limit reached', values: { 1: from, 2: window } }
    : { text: '{1} usage limit reached', values: { 1: from } }
  const to = move.to.provider === move.from.provider ? login : providerName(move.to.provider)
  if (!to) return { text: `Moved to another login: ${why.text}`, values: why.values }
  return { text: `Moved to {0}: ${why.text}`, values: { ...why.values, 0: to } }
}

/** Threads one press moves to another login: `items` is what `agent.configureBulk` takes. */
export interface LoginMove {
  provider: AgentProvider
  accountId: string
  items: BulkModelItemRequest[]
}

type LimitedTask = Pick<Task, 'id' | 'startLimit' | 'startedFrom'>

const startedBy = (task: LimitedTask) => task.startedFrom?.taskId ?? null

/**
 * The moves a card of started threads offers: one for each login its threads wait on, taking every thread of the same
 * starter that waits on that login too. `all` are the tasks of the card's own host.
 */
export function loginMoves<T extends LimitedTask>(
  shown: readonly T[],
  all: readonly T[],
  idOf: (task: T) => string = (task) => task.id,
): LoginMove[] {
  const moves = new Map<string, LoginMove>()
  for (const task of shown) {
    const limit = task.startLimit
    if (!limit?.moveTo) continue
    const key = ({ on }: StartLimit) => `${on.provider}:${on.accountId}`
    if (moves.has(key(limit))) continue
    const accountId = limit.moveTo
    const starter = startedBy(task)
    const waiting = all.filter(
      (other) =>
        !!other.startLimit?.moveTo &&
        key(other.startLimit) === key(limit) &&
        (idOf(other) === idOf(task) || (starter !== null && startedBy(other) === starter)),
    )
    moves.set(key(limit), {
      provider: limit.on.provider,
      accountId,
      // One button, one place: each keeps its own model on the login the button names.
      items: waiting.map((other) => ({ taskId: idOf(other), choice: { ...other.startLimit!.on, accountId } })),
    })
  }
  return [...moves.values()]
}

/** The button's words; `login` is the login's name, or null where names are hidden. */
export function loginMoveLabel(count: number, login: string | null): StartLine {
  if (count > 1)
    return login
      ? { text: 'Move {0} threads to {1}', values: { 0: count, 1: login } }
      : { text: 'Move {0} threads to another login', values: { 0: count } }
  return login ? { text: 'Move to {0}', values: { 0: login } } : { text: 'Move to another login' }
}
