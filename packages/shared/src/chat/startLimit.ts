// What a started thread that has not begun says about a usage limit, the same on the desktop and the phone: what holds
// it, the login the person can move it to in one press, and where a limit already moved it.
import type { AgentProvider, Task, UsageReading } from '../types'
import type { TranslationValues } from '../i18n'
import { providerName } from '../providers/providers'
import type { BulkModelChoice, BulkModelItemRequest } from './bulkModelChange'
import { limitedStartNote } from './threadStatus'

type LimitWindow = Pick<UsageReading, 'window' | 'scope'>

/** A model on one named login, for a chat or thread at a limit to continue on. */
export type LimitChoice = BulkModelChoice & { accountId: string }

/** Whether `to` is only another login of the same provider, so a thread keeps its own model there. */
export const loginOnly = (on: LimitChoice, to: LimitChoice): boolean =>
  on.provider === to.provider && on.accountId !== to.accountId

/** Where `to` takes a thread that runs on `on`. */
export const followChoice = (on: LimitChoice, to: LimitChoice): LimitChoice =>
  loginOnly(on, to) ? { ...on, accountId: to.accountId } : to

/** The usage limit a thread waits on before its agent has done anything. */
export interface StartLimit {
  /** The model and login it would start on, which are at the limit. */
  on: LimitChoice
  /** When it lifts; null when the provider did not say. */
  until: number | null
  /** Which limit it is; absent when the provider only refused the thread. */
  limit?: LimitWindow
  /**
   * The best place with room, for a client to offer as a button. Ramu does not take it by itself: it is another
   * subscription login, or the person chose to wait.
   */
  moveTo?: LimitChoice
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

/** Threads one press moves together: `items` is what `agent.configureBulk` takes. */
export interface LimitMove {
  /** What the first of them runs on now. */
  on: LimitChoice
  to: LimitChoice
  items: BulkModelItemRequest[]
}

type LimitedTask = Pick<Task, 'id' | 'startLimit' | 'startedFrom'>

const startedBy = (task: LimitedTask) => task.startedFrom?.taskId ?? null

/**
 * The moves a card of started threads offers: one for each login its threads wait on, taking every thread of the same
 * starter that waits on that login too. `all` are the tasks of the card's own host.
 */
export function limitMoves<T extends LimitedTask>(
  shown: readonly T[],
  all: readonly T[],
  idOf: (task: T) => string = (task) => task.id,
): LimitMove[] {
  const moves = new Map<string, LimitMove>()
  for (const task of shown) {
    const limit = task.startLimit
    if (!limit?.moveTo) continue
    // Threads going to another login go together whatever their models; to another model, only those offered the same.
    const key = ({ on, moveTo: to }: StartLimit) =>
      `${on.provider}:${on.accountId}:${!to || loginOnly(on, to) ? '' : `${to.provider}:${to.model}:${to.accountId}`}`
    if (moves.has(key(limit))) continue
    const to = limit.moveTo
    const starter = startedBy(task)
    const waiting = all.filter(
      (other) =>
        !!other.startLimit?.moveTo &&
        key(other.startLimit) === key(limit) &&
        (idOf(other) === idOf(task) || (starter !== null && startedBy(other) === starter)),
    )
    moves.set(key(limit), {
      on: limit.on,
      to,
      // One button, one place, though the login each was offered first may differ.
      items: waiting.map((other) => ({ taskId: idOf(other), choice: followChoice(other.startLimit!.on, to) })),
    })
  }
  return [...moves.values()]
}

/**
 * What a move is called: the login's name, or null where names are hidden; a move to another model is called by that
 * model, with the login where the host has several to name.
 */
export const moveName = (move: Pick<LimitMove, 'on' | 'to'>, model: string, login: string | null): string | null =>
  loginOnly(move.on, move.to) ? login : [model, login].filter(Boolean).join(' · ')

/** The button that moves a chat at its limit. */
export const chatMoveLabel = (name: string | null): StartLine =>
  name ? { text: 'Switch to {0}', values: { 0: name } } : { text: 'Switch to another login' }

/** The button's words; `login` is what `moveName` says. */
export function limitMoveLabel(count: number, login: string | null): StartLine {
  if (count > 1)
    return login
      ? { text: 'Move {0} threads to {1}', values: { 0: count, 1: login } }
      : { text: 'Move {0} threads to another login', values: { 0: count } }
  return login ? { text: 'Move to {0}', values: { 0: login } } : { text: 'Move to another login' }
}
