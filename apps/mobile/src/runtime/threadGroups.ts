import { shownDone } from '@ramu/shared/chat/threadDone'
import { listOrder, type ThreadSort } from '@ramu/shared/chat/threadOrder'
import { landed, type ChatThreadTask } from '@ramu/shared/chat/chatThreads'
import {
  chatThreadsFoldKey,
  CHAT_THREADS_SHOWN,
  chatsShown,
  chatThreadsUnder,
  type ChatThreadsMore,
  type ChatThreadsUnder,
} from '@ramu/shared/chat/threadFold'
import type { Identity, IdentitySnapshot } from '@ramu/shared/identities'
import {
  chatsAttention,
  chatsLayout,
  chatsParts,
  chatsSection,
  groupRows,
  needingIn,
  type ConversationGroup,
} from '@ramu/shared/chat/conversations'
import type { Task } from '@ramu/shared/types/workspace'
import type { WorkGroupKey } from '@ramu/shared/workGroups'

/**
 * As on the desktop, threads marked done, and finished threads whose work landed (merged, or pushed onto main), leave
 * their states and Pinned for one Done list, most recently finished first. Sending a message reopens a thread, which
 * brings it back.
 */
export function splitDone<T extends ChatThreadTask>(threads: readonly T[]): { open: T[]; done: T[] } {
  const isDone = (thread: T) => shownDone(thread) || (thread.status !== 'archived' && landed(thread))
  const finishedAt = (thread: T) => thread.doneAt ?? thread.lastActiveAt
  return {
    open: threads.filter((thread) => !isDone(thread)),
    done: threads.filter(isDone).sort((a, b) => finishedAt(b) - finishedAt(a)),
  }
}

/**
 * The open threads split for the list: pinned ones for their own section, narrowed like the rest, then the others, in
 * the order the list is sorted by.
 */
export function pinnedSplit<T extends { pinnedAt: number | null; position?: number | null; createdAt?: number }>(
  open: readonly T[],
  sort: ThreadSort,
  shown: (thread: T) => boolean,
): { pinned: T[]; unpinned: T[] } {
  const ordered = listOrder(open.filter(shown), sort)
  return {
    pinned: ordered.filter((thread) => thread.pinnedAt !== null),
    unpinned: ordered.filter((thread) => thread.pinnedAt === null),
  }
}

/** One group a person can drag within: a catalog key for its heading, or a chat app's or chat's own name. */
export interface ArrangeSection<T> {
  key: string
  title: string
  /** `title` as it stands, or a catalog key with `{0}`. */
  name?: string
  items: T[]
}

/**
 * The lists as the person arranges them by hand, every group open: the chats, each chat app's conversations, the
 * threads under each chat, then pinned and other open threads. Done threads keep their own order, so none are here.
 */
export function arrangeSections<
  T extends Parameters<typeof chatsRows>[0][number] & { title: string; pinnedAt: number | null },
>(
  threads: readonly T[],
  options: Pick<Parameters<typeof chatsRows<T>>[1], 'hostOf' | 'hosts' | 'inAppOn' | 'preferred'>,
): ArrangeSection<T>[] {
  const { rows, rest } = chatsRows(threads, {
    ...options,
    folded: false,
    appFolded: () => false,
    threadsFolded: () => false,
    doneOpen: () => false,
    allOpen: () => true,
    quiet: false,
    needOf: () => 'idle' as WorkGroupKey,
    sort: 'manual',
  })
  const chats: ArrangeSection<T> = { key: 'chats', title: 'Chats', items: [] }
  const apps: ArrangeSection<T>[] = []
  const under: ArrangeSection<T>[] = []
  let own = chats
  let chat: T | undefined
  for (const row of rows) {
    if (row.kind === 'chats-group') {
      own = { key: `app:${row.group.key}`, title: row.group.name, items: [] }
      apps.push(own)
    } else if (row.kind === 'conversation' && row.depth === 0) {
      chat = row.chat
      own.items.push(chat)
    } else if (row.kind === 'conversation' && chat) {
      const key = `under:${chat.id}`
      let section = under.find((entry) => entry.key === key)
      if (!section) under.push((section = { key, title: 'Under {0}', name: chat.title, items: [] }))
      section.items.push(row.chat)
    }
  }
  const { pinned, unpinned } = pinnedSplit(splitDone(rest).open, 'manual', () => true)
  return [
    chats,
    ...apps,
    ...under,
    { key: 'pinned', title: 'Pinned', items: pinned },
    { key: 'threads', title: 'Threads', items: unpinned },
  ].filter((section) => section.items.length > 0)
}

/**
 * The identities to narrow the list by, across the shown hosts: by id, since copying settings keeps an identity's id
 * on every host, so one choice covers them all. Null with fewer than two, where there is nothing to choose.
 */
export function identityChoices(
  snapshots: ReadonlyMap<string, IdentitySnapshot | null>,
  hostIds: readonly string[],
): Identity[] | null {
  const byId = new Map<string, Identity>()
  for (const hostId of hostIds)
    for (const identity of snapshots.get(hostId)?.settings.identities ?? [])
      if (!byId.has(identity.id)) byId.set(identity.id, identity)
  return byId.size >= 2 ? [...byId.values()] : null
}

/**
 * The identity a phone project (`<host>:<project>`) uses on its own host, once that host's identities are read. Work in
 * no project (chats) acts as the host's default identity, as on the host and on the desktop.
 */
export function identityOfProject(
  snapshots: ReadonlyMap<string, IdentitySnapshot | null>,
  computerId: string,
  projectId: string | null | undefined,
): string | undefined {
  const snapshot = snapshots.get(computerId)
  if (!projectId || projectId === 'no-project')
    return snapshot?.settings.identities.find((identity) => identity.isDefault)?.id
  const raw = projectId.slice(projectId.indexOf(':') + 1)
  return snapshot?.projects.find((entry) => entry.projectId === raw)?.identityId
}

/** Whether a thread shows when the list is narrowed to one identity; a thread whose identity is unknown always shows. */
export function inIdentityView(identity: string | undefined, only: string | null): boolean {
  return !only || !identity || identity === only
}

/** What a chat's row says of the threads under it: how many, whether they show and how they stand. */
export type ChatRowThreads = Pick<ChatThreadsUnder<unknown>, 'count' | 'open' | 'attention' | 'counts' | 'more'>

/** One row of the Chats section that leads the Threads tab. */
export type ChatsRow<T> =
  /** The "Chats" heading: folds, starts a chat on `host` and turns chats off there. Folded, it carries `attention`. */
  | { kind: 'chats-head'; host: string; folded: boolean; attention: 'needs-you' | 'running' | null }
  /**
   * One linked chat app's heading: its name, mark and `count`, which folds its conversations away. Folded, it carries
   * `attention`; `namesHost` when another host links an app of the same name.
   */
  | {
      kind: 'chats-group'
      group: ConversationGroup<T>
      count: number
      folded: boolean
      attention: 'needs-you' | 'running' | null
      namesHost: boolean
    }
  /**
   * A chat at depth 0, or a thread reporting to the chat above it at depth 1 and further in under the thread that
   * started it; `first` leads its list, the chats in the app or one chat app's group. A chat with threads under it
   * carries `threads`.
   */
  | {
      kind: 'conversation'
      chat: T
      first: boolean
      depth: number
      threads?: ChatRowThreads
      /** On a thread under a chat: whether it says its project, which the chat's threads don't all share. */
      namesProject?: boolean
      /** On a thread under a chat: it runs on another host than the chat, so it says which. */
      otherHost?: boolean
    }
  /** The row under a chat's threads that opens the quieter ones ("7 waiting · 2 finished"). */
  | { kind: 'chat-more'; chat: T; more: ChatThreadsMore }
  /** The quiet "N done" row under a chat, which shows or hides the chat's done threads. */
  | { kind: 'chat-done'; chat: T; count: number; open: boolean }
  /** The one row that holds a list's older idle chats ("Show 3 more"), or folds them back once open. */
  | { kind: 'chats-more'; key: string; hidden: number }
  /** Chats are on and there is none yet: one quiet row that starts the first. */
  | { kind: 'chats-start'; host: string }

/**
 * A chat app's group, or a chat with threads under it, as the list keeps watch on it, to open it when a chat or thread
 * inside starts needing the person.
 */
export interface WatchedChatApp {
  key: string
  folded: boolean
  needing: string[]
}

/** Where this phone remembers that a chat's threads are folded under it. */
export const chatThreadsFoldedKey = (host: string, chatId: string) => `pref-device:${chatThreadsFoldKey(host, chatId)}`

/**
 * The Chats section that leads the Threads tab, as the desktop's sidebar draws it, and the threads left for the
 * sections below: the chats in the app as one list by recency with no heading, then each linked chat app's
 * conversations under a heading that folds (`appFolded`, by the group's key). Every conversation stays here whatever it
 * is doing, pinned or done, and each thread reporting to a chat on its host sits under that chat, so neither is listed
 * twice, as `chatThreadsUnder` lists them, until the chat's chevron folds them away (`threadsFolded`): the quieter ones
 * behind its "more" row (`allOpen`) and done ones behind its own "N done" row (`doneOpen`). The "Chats" heading shows while a shown host keeps chats in the app; with chats off, linked chat apps'
 * conversations still lead the list without it. `quiet` (a status or project filter) leaves out Start a chat and an
 * empty section altogether, and shows a folded group's or chat's matches. `needOf` is `workGroup`, passed in because its imports
 * do not load outside the app.
 */
export function chatsRows<
  T extends ChatThreadTask &
    Pick<
      Task,
      'projectId' | 'channel' | 'reportsTo' | 'startedElsewhere' | 'startedFrom' | 'createdAt' | 'step' | 'waitingOn'
    > & {
      /** The thread's id on its host; `id` also names the host. */
      taskId: string
    },
>(
  threads: readonly T[],
  options: {
    hostOf: (thread: T) => string
    hosts: readonly string[]
    /** Whether a host keeps chats in the app: undefined until its settings are read, false on a host too old to. */
    inAppOn: (host: string) => boolean | undefined
    preferred: string | null
    folded: boolean
    /** Whether the person folded a chat app's group on this phone. */
    appFolded: (key: string) => boolean
    /** Whether the person folded a chat's threads on this phone. */
    threadsFolded: (host: string, chatId: string) => boolean
    /** Whether a chat's done threads show, for this visit to the list. */
    doneOpen: (host: string, chatId: string) => boolean
    /** Whether a chat's waiting, stopped and finished threads show, for this visit to the list. */
    allOpen: (host: string, chatId: string) => boolean
    quiet: boolean
    sort?: ThreadSort
    needOf: (thread: T) => WorkGroupKey
    /** Whether a finished thread has not been opened since it finished, so it stays with the live ones. */
    fresh?: (thread: T) => boolean
    /** Whether a list's older idle chats show ('own' for the chats in the app, else the chat app group's key). */
    moreChats?: (key: string) => boolean
  },
): { rows: ChatsRow<T>[]; rest: T[]; apps: WatchedChatApp[]; chats: WatchedChatApp[] } {
  const idOf = (thread: T) => thread.taskId
  const section = chatsSection(threads, options.hostOf, idOf)
  const layout = chatsLayout(section.groups, options.hosts, options.inAppOn, options.preferred)
  // A chat hidden with chats turned off takes no thread with it: the threads reporting to it list below again.
  const orphaned = new Set(
    section.groups
      .filter((group) => !layout.groups.includes(group))
      .flatMap((group) => Object.values(group.work).flat()),
  )
  const below = new Set(section.rest)
  const rest = orphaned.size ? threads.filter((thread) => below.has(thread) || orphaned.has(thread)) : section.rest
  const parts = chatsParts(layout.groups, options.sort)
  const apps = parts.apps.map((part) => ({
    key: part.group.key,
    folded: options.appFolded(part.group.key),
    needing: needingIn(part.rows, options.needOf),
  }))
  const rows: ChatsRow<T>[] = []
  const chats: WatchedChatApp[] = []
  if (!layout.shown || (options.quiet && !layout.groups.length)) return { rows, rest, apps, chats }
  const folded = layout.heading && options.folded
  if (layout.chatHost)
    rows.push({
      kind: 'chats-head',
      host: layout.chatHost,
      folded,
      attention: folded
        ? chatsAttention(
            layout.groups.flatMap((group) => groupRows(group).map((row) => row.task)),
            options.needOf,
          )
        : null,
    })
  if (folded) return { rows, rest, apps, chats }
  const list = (all: readonly { task: T; depth: number }[], partKey: string) => {
    // Chats with work under way lead and older idle ones wait behind Show more, as on the desktop.
    const shown = chatsShown(all, {
      sort: options.sort,
      more: options.moreChats?.(partKey) ?? false,
      filtering: options.quiet,
      selected: null,
    })
    const own: { chat: T; threads: T[] }[] = []
    for (const { task, depth } of shown.rows)
      if (depth === 0) own.push({ chat: task, threads: [] })
      else own.at(-1)?.threads.push(task)
    own.forEach(({ chat, threads }, index) => {
      const host = options.hostOf(chat)
      const folded = options.threadsFolded(host, chat.taskId)
      const under = chatThreadsUnder(threads, {
        folded,
        filtering: options.quiet,
        selected: null,
        doneOpen: options.doneOpen(host, chat.taskId),
        allOpen: options.allOpen(host, chat.taskId),
        sort: options.sort,
        shown: CHAT_THREADS_SHOWN,
        ...(options.fresh ? { fresh: options.fresh } : {}),
        idOf,
      })
      if (threads.length) chats.push({ key: chatThreadsFoldedKey(host, chat.taskId), folded, needing: under.needing })
      rows.push({
        kind: 'conversation',
        chat,
        first: index === 0,
        depth: 0,
        ...(threads.length
          ? {
              threads: {
                count: under.count,
                open: under.open,
                attention: under.attention,
                counts: under.counts,
                more: under.more,
              },
            }
          : {}),
      })
      const child = (row: { task: T; depth: number }) =>
        rows.push({
          kind: 'conversation',
          chat: row.task,
          first: false,
          depth: row.depth,
          namesProject: under.namesProject,
          otherHost: options.hostOf(row.task) !== host,
        })
      under.live.forEach(child)
      if (under.more) rows.push({ kind: 'chat-more', chat, more: under.more })
      if (under.open && under.doneCount > 1 && !options.quiet)
        rows.push({ kind: 'chat-done', chat, count: under.doneCount, open: under.doneOpen })
      under.done.forEach(child)
    })
    if (shown.hidden > 0 || shown.folds) rows.push({ kind: 'chats-more', key: partKey, hidden: shown.hidden })
  }
  list(parts.own, 'own')
  // Where the chats in the app list, above the chat apps' groups.
  if (layout.startRow && layout.chatHost && !options.quiet) rows.push({ kind: 'chats-start', host: layout.chatHost })
  for (const part of parts.apps) {
    const closed = options.appFolded(part.group.key) && !options.quiet
    rows.push({
      kind: 'chats-group',
      group: part.group,
      count: part.count,
      folded: closed,
      attention: closed
        ? chatsAttention(
            part.rows.map((row) => row.task),
            options.needOf,
          )
        : null,
      namesHost: part.namesHost,
    })
    if (!closed) list(part.rows, part.group.key)
  }
  return { rows, rest, apps, chats }
}
