import { shownDone } from '@ramu/shared/chat/threadDone'
import { listOrder, type ThreadSort } from '@ramu/shared/chat/threadOrder'
import type { ChatThreadTask } from '@ramu/shared/chat/chatThreads'
import { chatsShown, type FoldChoice, type ThreadsFold } from '@ramu/shared/chat/threadFold'
import type { IdentityChoice, IdentitySnapshot } from '@ramu/shared/identities'
import {
  chatsAttention,
  chatsLayout,
  chatsParts,
  chatsSection,
  groupRows,
  isConversation,
  type ConversationGroup,
} from '@ramu/shared/chat/conversations'
import type { ProjectGroup, Task } from '@ramu/shared/types/workspace'
import type { WorkGroupKey } from '@ramu/shared/workGroups'

/**
 * As on the desktop, only threads marked done leave their states and Pinned for one Done list, most recently marked
 * first. Sending a message reopens a thread, which brings it back.
 */
export function splitDone<T extends ChatThreadTask>(threads: readonly T[]): { open: T[]; done: T[] } {
  return {
    open: threads.filter((thread) => !shownDone(thread)),
    done: threads.filter(shownDone).sort((a, b) => b.doneAt! - a.doneAt!),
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

/** One group a person can drag within: a catalog key for its heading, or a chat app's own name. */
export interface ArrangeSection<T> {
  key: string
  title: string
  items: T[]
}

/**
 * The lists as the person arranges them by hand, every group open: the chats, those in each of the person's groups, each
 * chat app's conversations, then
 * pinned and other open threads. Done threads and a chat's own threads keep their own order, so none are here.
 */
export function arrangeSections<
  T extends Parameters<typeof chatsRows>[0][number] & { title: string; pinnedAt: number | null },
>(
  threads: readonly T[],
  options: Pick<Parameters<typeof chatsRows<T>>[1], 'hostOf' | 'hosts' | 'inAppOn' | 'preferred' | 'threadsOf'>,
): ArrangeSection<T>[] {
  const { rows, rest } = chatsRows(threads, {
    ...options,
    folded: false,
    appFolded: () => false,
    moreChats: () => true,
    quiet: false,
    needOf: () => 'idle' as WorkGroupKey,
    sort: 'manual',
  })
  const chats: ArrangeSection<T> = { key: 'chats', title: 'Projects', items: [] }
  const grouped: ArrangeSection<T>[] = []
  let own = chats
  for (const row of rows) {
    if (row.kind === 'chats-group' || row.kind === 'own-group') {
      const key = row.kind === 'own-group' ? `group:${row.group.id}` : `app:${row.group.key}`
      own = { key, title: row.group.name, items: [] }
      grouped.push(own)
    } else if (row.kind === 'conversation') own.items.push(row.chat)
  }
  const { pinned, unpinned } = pinnedSplit(splitDone(rest).open, 'manual', () => true)
  return [
    chats,
    ...grouped,
    { key: 'pinned', title: 'Pinned', items: pinned },
    { key: 'threads', title: 'Threads', items: unpinned },
  ].filter((section) => section.items.length > 0)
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
export function inIdentityView(identity: string | undefined, only: IdentityChoice | null): boolean {
  return !only || !identity || only.ids.includes(identity)
}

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
  /** The heading of a group the person made, which folds its projects away; folded, it carries `attention`. */
  | {
      kind: 'own-group'
      group: ProjectGroup
      count: number
      folded: boolean
      attention: 'needs-you' | 'running' | null
    }
  /** A chat, whatever threads it has: those are in its own Threads list. `first` leads its list. */
  | { kind: 'conversation'; chat: T; first: boolean }
  /** The line that ends a list of chats and holds its older idle ones. */
  | { kind: 'chats-fold'; key: string; fold: ThreadsFold }
  /** Chats are on and there is none yet: one quiet row that starts the first. */
  | { kind: 'chats-start'; host: string }

/**
 * The Chats section that leads the Threads tab, as the desktop's sidebar draws it, and the threads left for the
 * sections below: the chats in the app as one list by recency with no heading, then those the person put in groups
 * (`groupFolded`, by the group's id), then each linked chat app's
 * conversations under a heading that folds (`appFolded`, by the group's key). Every conversation stays here whatever it
 * is doing, pinned or done, as one row; the threads it leads (`threadsOf`) are in its own Threads list, so they are in
 * neither. The "Chats" heading shows while a shown host keeps chats in the app; with chats off, linked chat apps'
 * conversations still lead the list without it. `quiet` (a status or project filter) leaves out Start a chat and an
 * empty section altogether, shows a folded group's matches, and leaves every matching thread for the list below, a
 * chat's own too, so a filter never hides one. `needOf` is `workGroup`, passed in because its imports do not load
 * outside the app.
 */
export function chatsRows<
  T extends ChatThreadTask &
    Pick<Task, 'projectId' | 'channel' | 'reportsTo' | 'startedFrom' | 'createdAt' | 'step' | 'waitingOn'>,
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
    /** Whether the person folded a group of theirs on this phone, by its id. */
    groupFolded?: (id: string) => boolean
    /** Every thread a chat leads, on its host and linked ones, also those the list is narrowed away from. */
    threadsOf: (chat: T) => readonly T[]
    quiet: boolean
    sort?: ThreadSort
    needOf: (thread: T) => WorkGroupKey
    /** Whether a list's older idle chats show ('own' for the chats in the app, else the chat app group's key). */
    moreChats?: (key: string) => FoldChoice
  },
): { rows: ChatsRow<T>[]; rest: T[] } {
  const section = chatsSection(threads.filter(isConversation), options.hostOf)
  const layout = chatsLayout(section.groups, options.hosts, options.inAppOn, options.preferred)
  // A chat this list does not show (chats turned off, its host not picked) takes no thread with it.
  const led = new Set<T>()
  for (const group of layout.groups)
    for (const chat of group.tasks) {
      group.work[chat.id] = [...options.threadsOf(chat)]
      for (const thread of group.work[chat.id]!) led.add(thread)
    }
  const rest = threads.filter((thread) => !isConversation(thread) && (options.quiet || !led.has(thread)))
  const parts = chatsParts(layout.groups, options.sort)
  const rows: ChatsRow<T>[] = []
  if (!layout.shown || (options.quiet && !layout.groups.length)) return { rows, rest }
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
  if (folded) return { rows, rest }
  const list = (all: readonly { task: T; depth: number }[], partKey: string) => {
    // Chats with work under way lead and older idle ones wait behind one line, as on the desktop.
    const shown = chatsShown(all, {
      sort: options.sort,
      more: options.moreChats?.(partKey),
      filtering: options.quiet,
      selected: null,
    })
    shown.rows
      .filter((row) => row.depth === 0)
      .forEach(({ task }, index) => rows.push({ kind: 'conversation', chat: task, first: index === 0 }))
    if (shown.fold) rows.push({ kind: 'chats-fold', key: partKey, fold: shown.fold })
  }
  list(parts.own, 'own')
  // Where the chats in the app list, above the chat apps' groups.
  if (layout.startRow && layout.chatHost && !options.quiet) rows.push({ kind: 'chats-start', host: layout.chatHost })
  const inside = (part: { rows: readonly { task: T }[] }) =>
    chatsAttention(
      part.rows.map((row) => row.task),
      options.needOf,
    )
  for (const part of parts.groups) {
    const closed = !!options.groupFolded?.(part.group.id) && !options.quiet
    rows.push({
      kind: 'own-group',
      group: part.group,
      count: part.count,
      folded: closed,
      attention: closed ? inside(part) : null,
    })
    if (!closed) list(part.rows, `group:${part.group.id}`)
  }
  for (const part of parts.apps) {
    const closed = options.appFolded(part.group.key) && !options.quiet
    rows.push({
      kind: 'chats-group',
      group: part.group,
      count: part.count,
      folded: closed,
      attention: closed ? inside(part) : null,
      namesHost: part.namesHost,
    })
    if (!closed) list(part.rows, part.group.key)
  }
  return { rows, rest }
}
