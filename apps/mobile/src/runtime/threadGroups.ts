import { shownDone } from '@ramu/shared/chat/threadDone'
import { landed, type ChatThreadTask } from '@ramu/shared/chat/chatThreads'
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
 * brings it back. One still delivering stays out until it lands.
 */
export function splitDone<T extends ChatThreadTask & { delivery?: unknown }>(
  threads: readonly T[],
): { open: T[]; done: T[] } {
  const isDone = (thread: T) =>
    shownDone(thread) || (!thread.delivery && thread.status !== 'archived' && landed(thread))
  const finishedAt = (thread: T) => thread.doneAt ?? thread.lastActiveAt
  return {
    open: threads.filter((thread) => !isDone(thread)),
    done: threads.filter(isDone).sort((a, b) => finishedAt(b) - finishedAt(a)),
  }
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

/** The identity a phone project (`<host>:<project>`) uses on its own host, once that host's identities are read. */
export function identityOfProject(
  snapshots: ReadonlyMap<string, IdentitySnapshot | null>,
  computerId: string,
  projectId: string | null | undefined,
): string | undefined {
  if (!projectId) return undefined
  const raw = projectId.slice(projectId.indexOf(':') + 1)
  return snapshots.get(computerId)?.projects.find((entry) => entry.projectId === raw)?.identityId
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
  /**
   * A chat at depth 0, or a thread reporting to the chat above it at depth 1; `first` leads its list, the chats in
   * the app or one chat app's group.
   */
  | { kind: 'conversation'; chat: T; first: boolean; depth: number }
  /** Chats are on and there is none yet: one quiet row that starts the first. */
  | { kind: 'chats-start'; host: string }

/** A chat app's group as the list keeps watch on it, to open it when a chat inside starts needing the person. */
export interface WatchedChatApp {
  key: string
  folded: boolean
  needing: string[]
}

/**
 * The Chats section that leads the Threads tab, as the desktop's sidebar draws it, and the threads left for the
 * sections below: the chats in the app as one list by recency with no heading, then each linked chat app's
 * conversations under a heading that folds (`appFolded`, by the group's key). Every conversation stays here whatever it
 * is doing, pinned or done, and each thread reporting to a chat on its host sits under that chat, so neither is listed
 * twice. The "Chats" heading shows while a shown host keeps chats in the app; with chats off, linked chat apps'
 * conversations still lead the list without it. `quiet` (a status or project filter) leaves out Start a chat and an
 * empty section altogether, and shows a folded group's matches. `needOf` is `workGroup`, passed in because its imports
 * do not load outside the app.
 */
export function chatsRows<T extends Pick<Task, 'id' | 'projectId' | 'channel' | 'reportsTo' | 'lastActiveAt'>>(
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
    quiet: boolean
    needOf: (thread: T) => WorkGroupKey
  },
): { rows: ChatsRow<T>[]; rest: T[]; apps: WatchedChatApp[] } {
  const section = chatsSection(threads, options.hostOf)
  const layout = chatsLayout(section.groups, options.hosts, options.inAppOn, options.preferred)
  // A chat hidden with chats turned off takes no thread with it: the threads reporting to it list below again.
  const orphaned = new Set(
    section.groups
      .filter((group) => !layout.groups.includes(group))
      .flatMap((group) => Object.values(group.work).flat()),
  )
  const below = new Set(section.rest)
  const rest = orphaned.size ? threads.filter((thread) => below.has(thread) || orphaned.has(thread)) : section.rest
  const parts = chatsParts(layout.groups)
  const apps = parts.apps.map((part) => ({
    key: part.group.key,
    folded: options.appFolded(part.group.key),
    needing: needingIn(part.rows, options.needOf),
  }))
  const rows: ChatsRow<T>[] = []
  if (!layout.shown || (options.quiet && !layout.groups.length)) return { rows, rest, apps }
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
  if (folded) return { rows, rest, apps }
  const list = (items: readonly { task: T; depth: number }[]) =>
    items.forEach(({ task, depth }, index) =>
      rows.push({ kind: 'conversation', chat: task, first: index === 0, depth }),
    )
  list(parts.own)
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
    if (!closed) list(part.rows)
  }
  return { rows, rest, apps }
}
