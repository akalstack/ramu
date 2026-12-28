import type { Task } from '../types/workspace'
import { doneOrder } from '../doneThreads'
import { chatThreadGroups, type ChatThreadTask } from './chatThreads'
import { chatsParts, type ChatRow, type ConversationGroup } from './conversations'
import { listOrder, type ThreadSort } from './threadOrder'
import { startedGroup } from './startedThreads'
import { threadLifecycle } from './threadLifecycle'
import { threadStatus } from './threadStatus'

/** How many open threads a list shows before the rest wait behind its fold line. */
const CHAT_THREADS_SHOWN = 5

/** How many rows the sidebar's Threads section shows before the rest wait behind its fold line. */
export const THREADS_SHOWN = 10

/** How many idle chats the Chats section shows at rest, the most recent first; chats with work under way, pinned or on screen always show. */
export const CHATS_IDLE_SHOWN = 8

/**
 * The one slim line at the end of a list's open rows, which holds everything the list keeps back: "10 more · 32 done".
 * Each half opens its part and then folds it away again; a half with nothing to hold is null.
 */
export interface ThreadsFold {
  /** Open threads held back: how many, and how many of them work, which the line says. None of them needs the person. */
  more: { count: number; working: number; open: boolean; current?: true } | null
  /** Every done thread of the list, those still on their hosts too; `atLeast` when an older host cannot count its own. */
  done: { count: number; open: boolean; current?: true; atLeast?: true } | null
}

/**
 * How a group stands: open or closed as the person left it, or undefined while they never touched it. What they chose
 * holds whatever happens to its rows; only going to a thread inside a closed group opens it, once.
 */
export type FoldChoice = boolean | undefined

/** Words on a list's fold line: an English catalog key with its values. */
export interface FoldText {
  text: string
  values?: Record<string, string>
}

/** The words of each half of a list's fold line, the same on both apps; `format` writes a count as the reader does. */
export const foldText = {
  more: ({ count, working, open }: NonNullable<ThreadsFold['more']>, format: (count: number) => string): FoldText =>
    open
      ? { text: 'Show less' }
      : working
        ? { text: '{0} more, {1} working', values: { 0: format(count), 1: format(working) } }
        : { text: '{0} more', values: { 0: format(count) } },
  done: ({ count, open, atLeast }: NonNullable<ThreadsFold['done']>, format: (count: number) => string): FoldText =>
    open ? { text: 'Hide done' } : { text: atLeast ? '{0}+ done' : '{0} done', values: { 0: format(count) } },
  /** After the done threads that show: how many are still to come, or how reading them goes. */
  moreDone: ({ state, count }: DoneLine, format: (count: number) => string): FoldText =>
    state === 'loading'
      ? { text: 'Loading…' }
      : state === 'failed'
        ? { text: 'Couldn’t load more. Try again' }
        : count === null
          ? { text: 'More done' }
          : { text: '{0} more done', values: { 0: format(count) } },
  /** Under them, when a host's older ones cannot be read now. */
  missingDone: (hosts: readonly string[]): FoldText => ({
    text: 'Older done threads on {0} are missing for now',
    values: { 0: hosts.join(', ') },
  }),
}

/** The line after the done threads that show. `count` is null when an older host cannot say how many are left. */
export interface DoneLine {
  state: 'ready' | 'loading' | 'failed'
  count: number | null
}

/** A list's done threads as `DonePager` reads them. */
export interface DonePart<T> {
  /** Those that show once opened, newest first. */
  rows: readonly T[]
  total: number
  exact: boolean
  line: DoneLine | null
}

/** Whether a list's done threads show: as the person left them, and one alone while they never did. */
export const doneShows = (choice: FoldChoice, total: number): boolean => choice ?? total < 2

/** The done half of a list, from what its pager has read. */
function foldDone<T>(
  part: DonePart<T>,
  choice: FoldChoice,
  /** The thread on screen is one of them, shown or not. */
  current: boolean,
): { rows: T[]; line: DoneLine | null; fold: ThreadsFold['done'] } {
  const { total, exact } = part
  const open = doneShows(choice, total)
  return {
    rows: open ? [...part.rows] : [],
    line: open ? part.line : null,
    fold:
      total > 1 || (total && !open)
        ? {
            count: total,
            open,
            ...(exact ? {} : { atLeast: true as const }),
            ...(!open && current ? { current: true as const } : {}),
          }
        : null,
  }
}

const foldOf = (more: ThreadsFold['more'], done: ThreadsFold['done']): ThreadsFold | null =>
  more || done ? { more, done } : null

/**
 * What a list holds back of the rows it `may` fold: every one while the group is closed, the row on screen too
 * (`current`), so closing always hides the whole group and its line says where that row went. A row that would be held
 * alone shows, as the line would cost as much room, unless the person closed the group themselves.
 */
function holdBack<T>(may: readonly T[], choice: FoldChoice, onScreen: (entry: T) => boolean) {
  const held = choice || (choice === undefined && may.length < 2) ? [] : may
  return {
    held: new Set(held),
    folds: held.length > 0 || (!!choice && may.length > 1),
    current: held.some(onScreen) ? { current: true as const } : {},
  }
}

/** What a sidebar thread list shows: its open threads, and its done ones once opened. */
export interface ChatThreadList<T> {
  /** Needs you, then running, then finished and not yet done, as far as they show. */
  live: T[]
  /** The line after them; null with nothing held back. */
  fold: ThreadsFold | null
  /** Every done thread of the list. */
  doneCount: number
  /** Done threads that show, newest first. */
  done: T[]
  /** The line after them while more are to come. */
  doneLine: DoneLine | null
}

/**
 * Threads split for a sidebar list: open ones (needs you, working, waiting, stopped, then finished), then those marked
 * done, newest first. Only `doneAt` makes a thread done, which the host sets for the person, an agent or delivered
 * work: a turn ending, being read, losing selection or age never moves a row. The first few open threads show and the
 * rest, and every done one, wait behind one line (`fold`), the thread on screen too. What needs the person and a pinned
 * thread always show. A filter shows every match, done ones included.
 */
export function chatThreadList<T extends ChatThreadTask & Partial<Pick<Task, 'pinnedAt' | 'position' | 'createdAt'>>>(
  threads: readonly T[],
  state: {
    /** A filter is narrowing the list, so every match shows. */
    filtering: boolean
    selected: string | null
    moreLive?: FoldChoice
    doneOpen?: FoldChoice
    /** How many open threads show at rest; null holds back all that may be. */
    shown?: number | null
    /** The done threads as they are paged; without it every one in `threads` counts, newest first. */
    done?: DonePart<T>
    sort?: ThreadSort
  },
): ChatThreadList<T> {
  const limit = state.shown === undefined ? CHAT_THREADS_SHOWN : (state.shown ?? 0)
  const { filtering } = state
  const onScreen = (task: T) => task.id === state.selected
  const own = threads.filter((task) => task.status !== 'archived')
  const buckets = bucketsOf(own)
  const live = byBucket(
    listOrder(
      chatThreadGroups(own).flatMap((group) => group.threads),
      state.sort,
    ),
    buckets,
    state.sort,
  )
  const isLive = new Set(live.map((task) => task.id))
  const held = own.filter((task) => !isLive.has(task.id)).sort(doneOrder)
  const mayHold = live.filter(
    (task, index) => index >= limit && !task.pinnedAt && buckets.get(task) !== 'needs-you' && !filtering,
  )
  const more = holdBack(mayHold, state.moreLive, onScreen)
  const past = foldDone(
    state.done ?? { rows: held, total: held.length, exact: true, line: null },
    filtering ? true : state.doneOpen,
    held.some(onScreen),
  )
  return {
    live: live.filter((task) => !more.held.has(task)),
    fold: foldOf(
      more.folds
        ? {
            count: more.held.size,
            working: [...more.held].filter((task) => buckets.get(task) === 'working').length,
            open: !!state.moreLive,
            ...more.current,
          }
        : null,
      filtering ? null : past.fold,
    ),
    doneCount: state.done?.total ?? held.length,
    done: past.rows,
    doneLine: past.line,
  }
}

/**
 * A list whose open threads the caller has sorted and picked, split by the same rules as `chatThreadList`: the open ones
 * it shows `atRest`, one line for the others and the done ones, then the done ones once opened. The caller keeps threads at work in `atRest`, so none is held.
 */
export function pickedThreadList<T>(
  { open, atRest, done }: { open: readonly T[]; atRest: readonly T[]; done: DonePart<T> },
  state: { moreLive?: FoldChoice; doneOpen?: FoldChoice },
): Pick<ChatThreadList<T>, 'live' | 'fold' | 'done' | 'doneLine'> {
  const none = () => false
  const lead = new Set(atRest)
  const more = holdBack(
    open.filter((thread) => !lead.has(thread)),
    state.moreLive,
    none,
  )
  const past = foldDone(done, state.doneOpen, false)
  return {
    live: more.held.size ? [...atRest] : [...open],
    fold: foldOf(more.folds ? { count: more.held.size, working: 0, open: !!state.moreLive } : null, past.fold),
    done: past.rows,
    doneLine: past.line,
  }
}

/** Every live thread of a list in the order it shows, those held back included, so a drag can place them all. */
export const liveThreads = <T extends ChatThreadTask & Partial<Pick<Task, 'pinnedAt' | 'position' | 'createdAt'>>>(
  threads: readonly T[],
  sort: ThreadSort,
): T[] =>
  chatThreadList(threads, {
    filtering: false,
    selected: null,
    moreLive: true,
    sort,
  }).live

/** Every chat of a part of the Chats section in the order it shows, those held back included. */
export const chatsInOrder = <T extends BucketTask & Pick<Task, 'id'> & Partial<Pick<Task, 'pinnedAt'>>>(
  rows: readonly ChatRow<T>[],
  sort: ThreadSort,
): T[] =>
  chatsShown(rows, { sort, more: true, filtering: false, selected: null }).rows.flatMap((row) =>
    row.depth === 0 ? [row.task] : [],
  )

/**
 * The order the lists show by themselves, group after group: each section's chats, the threads under each, then the
 * other threads. The first switch to the person's own order saves it, so nothing moves until they drag.
 */
export function autoOrder<
  T extends ChatThreadTask & Partial<Pick<Task, 'pinnedAt' | 'position' | 'createdAt' | 'group'>>,
>(groups: readonly ConversationGroup<T>[], rest: readonly T[]): T[] {
  const parts = chatsParts(groups)
  const chats = [parts.own, ...[...parts.groups, ...parts.apps].map((part) => part.rows)].flatMap((rows) =>
    chatsInOrder(rows, 'auto'),
  )
  const under = groups.flatMap((group) => group.tasks.map((chat) => group.work[chat.id] ?? []))
  return [...chats, ...[...under, rest].flatMap((list) => liveThreads(list, 'auto'))]
}

/** How a chat's unfinished threads list, in this order: the first shows, the rest fold. */
const BUCKETS = ['needs-you', 'working', 'waiting', 'stopped', 'finished'] as const
type Bucket = (typeof BUCKETS)[number]

type BucketTask = ChatThreadTask & Partial<Pick<Task, 'step' | 'waitingOn'>>

function bucketOf(task: BucketTask): Bucket {
  const group = startedGroup(task, task.goalState)
  if (group === 'needs-you' || group === 'working' || group === 'waiting') return group
  // A start still queued has not run, so it waits rather than finished.
  if (threadLifecycle(task, task.goalState).state === 'queued') return 'waiting'
  const kind = threadStatus(task, false, task.goalState)?.kind
  return kind === 'stopped' || kind === 'paused' ? 'stopped' : 'finished'
}

/** Each thread's bucket; what `chatThreadGroups` lists as needing the person counts as needs you whatever else it says. */
function bucketsOf<T extends BucketTask>(threads: readonly T[]): Map<T, Bucket> {
  const needs = new Set(chatThreadGroups(threads).find((group) => group.key === 'needs-you')?.threads ?? [])
  return new Map(threads.map((task) => [task, needs.has(task) ? 'needs-you' : bucketOf(task)]))
}

/** The person's own order stands as it is; otherwise pinned threads lead and the rest go by how they stand. */
function byBucket<T extends Partial<Pick<Task, 'pinnedAt'>>>(
  list: readonly T[],
  buckets: ReadonlyMap<T, Bucket>,
  sort: ThreadSort | undefined,
): T[] {
  if (sort === 'manual') return [...list]
  const rank = (task: T) => (task.pinnedAt ? -1 : BUCKETS.indexOf(buckets.get(task) ?? 'finished'))
  return [...list].sort((a, b) => rank(a) - rank(b))
}

/** Whether a thread is under way: asking the person, at work or waiting its turn. */
const underWay = (task: BucketTask): boolean => {
  const bucket = bucketOf(task)
  return bucket === 'needs-you' || bucket === 'working' || bucket === 'waiting'
}

/** What the Chats section shows of one part of its list: its rows, and the line that holds older idle chats. */
export interface ChatsShown<T> {
  /** Each shown chat, then the threads reporting to it. */
  rows: ChatRow<T>[]
  /** The line after them, for the older idle chats; null with none held back. */
  fold: ThreadsFold | null
}

/**
 * Part of the Chats section, as it shows: chats with work under way (the chat itself or a thread under it asks the
 * person, works or waits) lead after pinned ones, then the rest by recency; the person's own order stands as it is.
 * The first few (`shown`) and every pinned or busy chat show, and older idle chats wait behind one line (`more` opens
 * them), the chat of the thread on screen too. A filter shows every match.
 */
export function chatsShown<T extends BucketTask & Pick<Task, 'id'> & Partial<Pick<Task, 'pinnedAt'>>>(
  rows: readonly ChatRow<T>[],
  state: { sort?: ThreadSort; more?: FoldChoice; filtering: boolean; selected: string | null; shown?: number },
): ChatsShown<T> {
  const groups: ChatRow<T>[][] = []
  for (const row of rows) {
    if (row.depth === 0) groups.push([row])
    else groups.at(-1)?.push(row)
  }
  const chats = groups.map((own) => ({ rows: own, busy: own.some((row) => underWay(row.task)) }))
  const ordered =
    state.sort === 'manual'
      ? chats
      : [...chats].sort(
          (a, b) =>
            Number(!!b.rows[0]!.task.pinnedAt) - Number(!!a.rows[0]!.task.pinnedAt) || Number(b.busy) - Number(a.busy),
        )
  const limit = state.shown ?? CHATS_IDLE_SHOWN
  // Idle chats count on their own, so a busy chat never takes an idle one's place.
  const idleRank = new Map(ordered.filter((chat) => !chat.busy).map((chat, index) => [chat, index]))
  const mayHold = ordered.filter(
    (chat) => !state.filtering && !chat.busy && !chat.rows[0]!.task.pinnedAt && idleRank.get(chat)! >= limit,
  )
  const { held, folds, current } = holdBack(mayHold, state.more, (chat) =>
    chat.rows.some((row) => row.task.id === state.selected),
  )
  return {
    rows: ordered.filter((chat) => !held.has(chat)).flatMap((chat) => chat.rows),
    fold: foldOf(folds ? { count: held.size, working: 0, open: !!state.more, ...current } : null, null),
  }
}
