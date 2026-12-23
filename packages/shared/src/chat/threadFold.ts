import type { Task } from '../types/workspace'
import { parentThreadId, nestUnderParents } from '../workThreads'
import { chatThreadGroups, type ChatThreadTask } from './chatThreads'
import { chatsParts, type ChatRow, type ConversationGroup } from './conversations'
import { listOrder, type ThreadSort } from './threadOrder'
import { startedCounts, startedGroup, type StartedCounts } from './startedThreads'
import { threadLifecycle } from './threadLifecycle'
import { threadStatus } from './threadStatus'

/** How many open threads a list shows before the rest wait behind its fold line. */
export const CHAT_THREADS_SHOWN = 5

/** How many rows the sidebar's Threads section shows before the rest wait behind its fold line. */
export const THREADS_SHOWN = 10

/** How many done threads a list shows once opened, newest first, and how many each "N more done" adds. */
export const DONE_SHOWN = 10

/** How many idle chats the Chats section shows at rest, the most recent first; chats with work under way, pinned or on screen always show. */
export const CHATS_IDLE_SHOWN = 8

/**
 * The one slim line at the end of a list's open rows, which holds everything the list keeps back: "10 more · 32 done".
 * Each half opens its part and then folds it away again; a half with nothing to hold is null.
 */
export interface ThreadsFold {
  /** Open threads held back: how many, and how many of them work, which the line says. None of them needs the person. */
  more: { count: number; working: number; open: boolean; current?: true } | null
  /** Every done thread of the list. */
  done: { count: number; open: boolean; current?: true } | null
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
  done: ({ count, open }: NonNullable<ThreadsFold['done']>, format: (count: number) => string): FoldText =>
    open ? { text: 'Hide done' } : { text: '{0} done', values: { 0: format(count) } },
  /** After the done threads that show: how many are still to come. */
  moreDone: (count: number, format: (count: number) => string): FoldText => ({
    text: '{0} more done',
    values: { 0: format(count) },
  }),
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
  /** Done threads still to come while they are open, a step at a time. */
  doneHidden: number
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
    /** How many done threads show once opened; each step adds `DONE_SHOWN`. */
    doneShown?: number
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
  const done = own.filter((task) => !isLive.has(task.id)).sort((a, b) => b.lastActiveAt - a.lastActiveAt)
  const mayHold = live.filter(
    (task, index) => index >= limit && !task.pinnedAt && buckets.get(task) !== 'needs-you' && !filtering,
  )
  const more = holdBack(mayHold, state.moreLive, onScreen)
  const past = holdBack(filtering ? [] : done, state.doneOpen, onScreen)
  // An open group's later steps still show the thread on screen.
  const steps = filtering || !state.doneOpen ? [] : done.slice(state.doneShown ?? DONE_SHOWN)
  const later = holdBack(
    steps.filter((task) => !onScreen(task)),
    undefined,
    onScreen,
  ).held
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
      past.folds ? { count: done.length, open: !!state.doneOpen, ...past.current } : null,
    ),
    doneCount: done.length,
    done: done.filter((task) => !past.held.has(task) && !later.has(task)),
    doneHidden: later.size,
  }
}

/**
 * A list whose open threads the caller has sorted and picked, split by the same rules as `chatThreadList`: the open ones
 * it shows `atRest`, one line for the others and the done ones, then the done ones once opened. `older` counts done
 * threads still on their hosts, which the line counts too. The caller keeps threads at work in `atRest`, so none is held.
 */
export function pickedThreadList<T>(
  { open, atRest, done, older }: { open: readonly T[]; atRest: readonly T[]; done: readonly T[]; older: number },
  state: { moreLive?: FoldChoice; doneOpen?: FoldChoice; doneShown?: number },
): Pick<ChatThreadList<T>, 'live' | 'fold' | 'done' | 'doneHidden'> {
  const none = () => false
  const lead = new Set(atRest)
  const more = holdBack(
    open.filter((thread) => !lead.has(thread)),
    state.moreLive,
    none,
  )
  const count = done.length + older
  const doneOpen = state.doneOpen ?? count < 2
  const later = holdBack(doneOpen ? done.slice(state.doneShown ?? DONE_SHOWN) : [], undefined, none).held
  return {
    live: more.held.size ? [...atRest] : [...open],
    fold: foldOf(
      more.folds ? { count: more.held.size, working: 0, open: !!state.moreLive } : null,
      count > 1 || (count && !doneOpen) ? { count, open: doneOpen } : null,
    ),
    done: doneOpen ? done.filter((thread) => !later.has(thread)) : [],
    doneHidden: doneOpen ? later.size + older : 0,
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

/**
 * The order the lists show by themselves, group after group: each section's chats, the threads under each, then the
 * other threads. The first switch to the person's own order saves it, so nothing moves until they drag.
 */
export function autoOrder<T extends ChatThreadTask & Partial<Pick<Task, 'pinnedAt' | 'position' | 'createdAt'>>>(
  groups: readonly ConversationGroup<T>[],
  rest: readonly T[],
): T[] {
  const parts = chatsParts(groups)
  const chats = [parts.own, ...parts.apps.map((part) => part.rows)].flatMap((rows) =>
    rows.flatMap((row) => (row.depth === 0 ? [row.task] : [])),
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

/** The key a chat keeps whether its threads are folded under on a device: one per chat and host. */
export const chatThreadsFoldKey = (host: string, chatId: string) => `chat-threads-folded:${host}:${chatId}`

/** A thread as it lists under its chat: one level in, and further in under the thread that started it. */
export interface ChatThreadRow<T> {
  task: T
  /** 1 right under the chat, one more for each thread above it that started it. */
  depth: number
}

/** What a chat shows of the threads reporting to it, the same on the desktop and the phone. */
export interface ChatThreadsUnder<T> {
  /** Whether they show under the chat: unfolded, or a filter is showing its matches whatever the fold says. */
  open: boolean
  /** Unfinished threads that show; empty while folded. */
  live: ChatThreadRow<T>[]
  /** The line after them, which holds the rest and the done ones; null while folded or with nothing held back. */
  fold: ThreadsFold | null
  /**
   * Whether the chat's own host's threads span several projects, so each row has to say which is its own. A thread on
   * another host says its host instead.
   */
  namesProject: boolean
  /** Every done thread under the chat. */
  doneCount: number
  /** The done threads that show, newest first; empty while folded. */
  done: ChatThreadRow<T>[]
  /** Done threads still to come while they are open, a step at a time. */
  doneHidden: number
  /** What the chat's row says of them, folded or not: how many, and whether one needs the person. */
  count: number
  attention: boolean
  /** Folded with the thread on screen among them, which the chat's row says. */
  current: boolean
  /** How many work, wait and need the person, for the chat's summary line. */
  counts: StartedCounts
}

/**
 * The threads reporting to a chat, as both apps list them under it, short enough to scan however many there are, held
 * back as `chatThreadList` says: with `shown`, the first that many show; without it only what needs the person does. A
 * thread that another of them started sits under that one, one level further in. Folded (`folded`), none show and the
 * chat's row keeps the count and the needs-you mark. A filter (`filtering`) shows its matches whatever the folds say.
 */
export function chatThreadsUnder<
  T extends ChatThreadTask &
    Pick<Task, 'projectId' | 'startedFrom' | 'createdAt' | 'step'> &
    Partial<Pick<Task, 'waitingOn' | 'pinnedAt' | 'position'>>,
>(
  threads: readonly T[],
  state: {
    folded: boolean
    filtering: boolean
    selected: string | null
    doneOpen?: FoldChoice
    /** How many done threads show once opened. */
    doneShown?: number
    /** Whether every unfinished thread shows. */
    allOpen?: FoldChoice
    sort?: ThreadSort
    /** How many unfinished threads show before the rest are held back. */
    shown?: number
    /** A thread's id as its host names it, which `startedFrom` uses; a phone's rows carry it apart. */
    idOf?: (task: T) => string
  },
): ChatThreadsUnder<T> {
  const list = chatThreadList(threads, {
    filtering: state.filtering,
    selected: state.selected,
    moreLive: state.allOpen,
    doneOpen: state.doneOpen,
    doneShown: state.doneShown,
    shown: state.shown ?? null,
    sort: state.sort,
  })
  const open = !state.folded || state.filtering
  const own = threads.filter((task) => task.status !== 'archived')
  const nest = (tasks: readonly T[]): ChatThreadRow<T>[] =>
    nestUnderParents(tasks, state.idOf ?? ((task) => task.id), parentThreadId).map((row) => ({
      task: row.thread,
      depth: row.depth + 1,
    }))
  const projects = new Set(
    [...chatThreadGroups(own).flatMap((group) => group.threads), ...list.done]
      .filter((task) => !task.startedFrom?.host)
      .map((task) => task.projectId),
  )
  return {
    open,
    live: open ? nest(list.live) : [],
    fold: open ? list.fold : null,
    namesProject: projects.size > 1,
    doneCount: list.doneCount,
    done: open ? nest(list.done) : [],
    doneHidden: open ? list.doneHidden : 0,
    count: own.length - list.doneCount || list.doneCount,
    attention: chatThreadGroups(threads).some((group) => group.key === 'needs-you' && group.threads.length > 0),
    current: !open && own.some((task) => task.id === state.selected),
    counts: startedCounts(
      threads.flatMap((task) => {
        if (task.status === 'archived') return []
        const group = startedGroup(task, task.goalState)
        return group === 'done' ? [] : [{ group }]
      }),
    ),
  }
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
