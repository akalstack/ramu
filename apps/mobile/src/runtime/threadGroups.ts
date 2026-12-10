import { shownDone } from '@ramu/shared/chat/threadDone'
import { landed, type ChatThreadTask } from '@ramu/shared/chat/chatThreads'
import type { Identity, IdentitySnapshot } from '@ramu/shared/identities'
import {
  chatsAttention,
  chatsLayout,
  chatsSection,
  groupRows,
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
  /** A group's quiet name: the host's chats in the app, or one chat app's conversations. */
  | { kind: 'chats-group'; group: ConversationGroup<T> }
  /** A chat at depth 0, or a thread reporting to the chat above it at depth 1. */
  | { kind: 'conversation'; chat: T; first: boolean; depth: number }
  /** Chats are on and there is none yet: one quiet row that starts the first. */
  | { kind: 'chats-start'; host: string }

/**
 * The Chats section that leads the Threads tab, as the desktop's sidebar draws it, and the threads left for the
 * sections below. Every conversation stays here whatever it is doing, pinned or done, and each thread reporting to a
 * chat on its host sits under that chat, so neither is listed twice. The heading shows while a shown host keeps chats in the app; with chats off, linked chat apps' conversations still lead
 * the list without it. `quiet` (a status or project filter) leaves out Start a chat, and an empty section altogether.
 * `needOf` is `workGroup`, passed in because its imports do not load outside the app.
 */
export function chatsRows<T extends Pick<Task, 'id' | 'projectId' | 'channel' | 'reportsTo'>>(
  threads: readonly T[],
  options: {
    hostOf: (thread: T) => string
    hosts: readonly string[]
    /** Whether a host keeps chats in the app: undefined until its settings are read, false on a host too old to. */
    inAppOn: (host: string) => boolean | undefined
    preferred: string | null
    folded: boolean
    quiet: boolean
    needOf: (thread: T) => WorkGroupKey
  },
): { rows: ChatsRow<T>[]; rest: T[] } {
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
  for (const group of layout.groups) {
    rows.push({ kind: 'chats-group', group })
    groupRows(group).forEach(({ task, depth }, index) =>
      rows.push({ kind: 'conversation', chat: task, first: index === 0, depth }),
    )
  }
  if (layout.startRow && layout.chatHost && !options.quiet) rows.push({ kind: 'chats-start', host: layout.chatHost })
  return { rows, rest }
}
