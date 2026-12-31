import { parentThreadId } from '../workThreads'
import { projectGroups } from './projectGroups'
import { listOrder, type ThreadSort } from './threadOrder'
import { NO_PROJECT, type ProjectGroup, type Task } from '../types/workspace'

/**
 * The channel id the host gives its chats inside the app (Chat in Ramu), beside linked chat apps' ids. Servers and
 * skills kept to chat apps name it in their list to reach those chats too.
 */
export const IN_APP_CHAT_ID = 'ramu-chat'

type ConversationTask = Pick<Task, 'projectId' | 'channel'>
type ListedTask = ConversationTask &
  Pick<Task, 'id' | 'reportsTo'> &
  Partial<Pick<Task, 'providers' | 'startedFrom' | 'startedElsewhere'>>

/** A chat with Ramu inside the app, as the host marks it; never read from a title. */
export const isInAppChat = (task: ConversationTask) => task.projectId === NO_PROJECT && task.channel?.inApp === true

/**
 * A chat in the app nobody has written in yet: the task list says no agent has worked in it. Lists leave it out, so
 * opening New chat and leaving never adds an empty row; a list that cannot say (no `providers`) keeps it.
 */
export const isUnwrittenChat = (task: ConversationTask & Partial<Pick<Task, 'providers'>>) =>
  isInAppChat(task) && task.providers?.length === 0

/** A conversation's own long-lived thread: a chat inside the app, or a chat app's conversation, with no project. */
export const isConversation = (task: ConversationTask) => task.projectId === NO_PROJECT && !!task.channel

/** One group under Chats: a host's chats inside the app, or one chat app's conversations on a host. */
export interface ConversationGroup<T> {
  /** `<host>:<channel id>`, unique across hosts. */
  key: string
  host: string
  kind: 'in-app' | 'chat-app'
  /** The chat app's channel id, or `IN_APP_CHAT_ID`. */
  channelId: string
  /** The chat app's name as the host saved it; the in-app group is named where it is drawn. */
  name: string
  tasks: T[]
  /** The threads reporting to each chat (by its task id), started from it or following it, listed under it. */
  work: Record<string, T[]>
  /** Each asking person's thread and the listed conversation it stands beside, by task id. */
  beside?: Record<string, string>
}

/** A group's rows: each chat with the threads that report to it right under it. */
export const groupRows = <T extends Pick<Task, 'id'>>(group: ConversationGroup<T>): { task: T; depth: number }[] =>
  group.tasks.flatMap((task) => [
    { task, depth: 0 },
    ...(group.work[task.id] ?? []).map((thread) => ({ task: thread, depth: 1 })),
  ])

/**
 * The Chats section that leads the thread list, and the threads below it: each host's chats inside the app first, then
 * each chat app's conversations under that app, in the order the list meets them. A conversation stays in its group
 * whatever it is doing, so it is never listed twice; a chat nobody has written in is not listed at all. A thread
 * reporting back to a chat on its host (`reportsTo`, from the task list) is listed under that chat instead of below, as
 * are the threads it started itself, including those on another host (`startedElsewhere`).
 */
export function chatsSection<T extends ListedTask>(
  tasks: readonly T[],
  hostOf: (task: T) => string,
  /** A thread's id as its host names it, which `reportsTo` and `startedFrom` use; a phone's rows carry it apart. */
  idOf: (task: T) => string = (task) => task.id,
): { groups: ConversationGroup<T>[]; rest: T[] } {
  const inApp = new Map<string, ConversationGroup<T>>()
  const apps = new Map<string, ConversationGroup<T>>()
  /** Each chat's group and row id, by `<host>:<task id on the host>`. */
  const chats = new Map<string, { group: ConversationGroup<T>; id: string }>()
  const others: T[] = []
  for (const task of tasks) {
    if (isUnwrittenChat(task)) continue
    if (!isConversation(task) || !task.channel) {
      others.push(task)
      continue
    }
    const host = hostOf(task)
    const inside = isInAppChat(task)
    const groups = inside ? inApp : apps
    const key = `${host}:${task.channel.id}`
    const group = groups.get(key) ?? {
      key,
      host,
      kind: inside ? ('in-app' as const) : ('chat-app' as const),
      channelId: task.channel.id,
      name: task.channel.name,
      tasks: [],
      work: {},
    }
    group.tasks.push(task)
    groups.set(key, group)
    chats.set(`${host}:${idOf(task)}`, { group, id: task.id })
  }
  for (const group of apps.values())
    for (const task of group.tasks) {
      const chat = task.channel?.beside && chats.get(`${group.host}:${task.channel.beside}`)
      if (chat && chat.group === group) (group.beside ??= {})[task.id] = chat.id
    }
  // Which thread started each one that runs on another host, by its id there, which no other thread shares.
  const elsewhere = new Map(
    tasks.flatMap((task) => (task.startedElsewhere ?? []).map((id) => [id, `${hostOf(task)}:${idOf(task)}`] as const)),
  )
  // Each listed thread's chat, by `<host>:<task id on the host>`, so what such a thread started lists under the same chat.
  const under = new Map<string, string>()
  let waiting = others
  for (let found = true; found;) {
    found = false
    waiting = waiting.filter((task) => {
      const host = hostOf(task)
      const parent = parentThreadId(task)
      const starter = elsewhere.get(idOf(task))
      const chat =
        task.reportsTo && chats.has(`${host}:${task.reportsTo}`)
          ? `${host}:${task.reportsTo}`
          : parent
            ? // The chat that started it keeps it once `reportsTo` lapses (the chat stopped, or the app restarted).
              chats.has(`${host}:${parent}`)
              ? `${host}:${parent}`
              : under.get(`${host}:${parent}`)
            : starter && chats.has(starter)
              ? starter
              : starter && under.get(starter)
      if (!chat) return true
      under.set(`${host}:${idOf(task)}`, chat)
      found = true
      return false
    })
  }
  const rest = waiting
  // Filled in the list's own order, not the order their chats were found in.
  for (const task of others) {
    const key = under.get(`${hostOf(task)}:${idOf(task)}`)
    if (!key) continue
    const chat = chats.get(key)!
    ;(chat.group.work[chat.id] ??= []).push(task)
  }
  return { groups: [...inApp.values(), ...apps.values()], rest }
}

/** A chat's row at depth 0, or a thread reporting to the chat above it at depth 1. */
export interface ChatRow<T> {
  task: T
  depth: number
}

/** One linked chat app's conversations under Chats, as a group that folds under the app's name, mark and count. */
export interface ChatAppPart<T> {
  group: ConversationGroup<T>
  /** Each conversation, the most recently active first, with the threads reporting to it under it. */
  rows: ChatRow<T>[]
  /** How many conversations it holds, for its heading ("Telegram · 4"). */
  count: number
  /** Another shown host links an app of the same name, so the heading names this one's host to tell them apart. */
  namesHost: boolean
}

/** One of the person's own groups, as a group that folds under its name and count. */
export interface ProjectGroupPart<T> {
  group: ProjectGroup
  rows: ChatRow<T>[]
  count: number
}

/** Keeps the threads of the people who ask in a conversation right under it, all where the first of them stands. */
function besideTheirs<T extends Pick<Task, 'id'>>(tasks: readonly T[], beside: Record<string, string>): T[] {
  const lead = (task: T) => beside[task.id] ?? task.id
  const placed = new Map<string, T[]>()
  for (const task of tasks) placed.set(lead(task), [...(placed.get(lead(task)) ?? []), task])
  return [...placed].flatMap(([id, together]) => [
    ...together.filter((task) => task.id === id),
    ...together.filter((task) => task.id !== id),
  ])
}

/**
 * The Chats section's parts, the same on the desktop and the phone. `own`: every host's chats in the app as one list
 * with no heading, the most recently active first, but those the person put in a group (`groups`, in their order). A
 * pinned one stays on top of `own` whatever its group. `apps`: each linked chat app's conversations as a group of its own,
 * the most recently active first inside. Either way each chat has the threads that report to it right under it.
 */
export function chatsParts<
  T extends Pick<Task, 'id' | 'lastActiveAt'> & Partial<Pick<Task, 'pinnedAt' | 'position' | 'createdAt' | 'group'>>,
>(
  groups: readonly ConversationGroup<T>[],
  sort: ThreadSort = 'auto',
): { own: ChatRow<T>[]; groups: ProjectGroupPart<T>[]; apps: ChatAppPart<T>[] } {
  const byRecency = (list: readonly ConversationGroup<T>[]): ChatRow<T>[] => {
    const chats = list.flatMap((group) => group.tasks.map((task) => ({ task, work: group.work[task.id] ?? [] })))
    const work = new Map(chats.map((chat) => [chat.task, chat.work]))
    const recent = chats.map((chat) => chat.task).sort((a, b) => b.lastActiveAt - a.lastActiveAt)
    const beside = Object.assign({}, ...list.map((group) => group.beside)) as Record<string, string>
    return besideTheirs(listOrder(recent, sort), beside).flatMap((task) => [
      { task, depth: 0 },
      ...work.get(task)!.map((thread) => ({ task: thread, depth: 1 })),
    ])
  }
  const apps = groups.filter((group) => group.kind === 'chat-app')
  const inApp = groups.filter((group) => group.kind === 'in-app')
  const inGroup = (task: T) => !!task.group && !task.pinnedAt
  const only = (keep: (task: T) => boolean) =>
    byRecency(inApp.map((group) => ({ ...group, tasks: group.tasks.filter(keep) })))
  return {
    own: only((task) => !inGroup(task)),
    // Named and placed by every project in it, a pinned one too.
    groups: projectGroups(inApp.flatMap((group) => group.tasks)).flatMap(({ group }) => {
      const rows = only((task) => inGroup(task) && task.group!.id === group.id)
      return rows.length ? [{ group, rows, count: rows.filter((row) => row.depth === 0).length }] : []
    }),
    apps: apps.map((group) => ({
      group,
      rows: byRecency([group]),
      count: group.tasks.length,
      namesHost: apps.some((other) => other !== group && other.name === group.name),
    })),
  }
}

/** The key a chat app's group keeps its fold under on a device: one per linked app and host. */
export const chatAppFoldKey = (group: Pick<ConversationGroup<unknown>, 'key'>) => `chat-app-folded:${group.key}`

/** The key one of the person's own groups keeps its fold under on a device. */
export const projectGroupFoldKey = (group: Pick<ProjectGroup, 'id'>) => `project-group-folded:${group.id}`

/** What a thread needs, as `workGroup` (`@ramu/shared/workGroups`) reads it. */
type Need = 'needs-you' | 'running' | 'waiting' | 'landing' | 'idle'

/**
 * The mark the folded Chats heading carries, so a conversation that needs the person is not hidden by the fold: amber
 * when any needs them, otherwise working while any runs.
 */
export function chatsAttention<T>(tasks: readonly T[], needOf: (task: T) => Need): 'needs-you' | 'running' | null {
  const needs = tasks.map(needOf)
  if (needs.includes('needs-you')) return 'needs-you'
  return needs.includes('running') ? 'running' : null
}

/** How the Chats section draws, from its groups and which shown hosts keep chats in the app. */
export interface ChatsLayout<T> {
  /** False when no shown host has chats and there is no chat app conversation: the section is not drawn at all. */
  shown: boolean
  /** The "Chats" heading, with its fold, "+" and menu, while a shown host keeps chats in the app. */
  heading: boolean
  /** The host the section stands for: the preferred one when it keeps chats. */
  chatHost: string | null
  /** The quiet 'Start a project' row: there is no chat yet. */
  startRow: boolean
  /** A host too old for chats in the app has none. */
  groups: ConversationGroup<T>[]
}

/**
 * The preferred host when it keeps chats in the app, else the first shown host that does; null while none is known to.
 * Where a new chat starts is `newChatHost`, which also knows who is online and what was used last.
 */
export function chatHostOf(
  hosts: readonly string[],
  inAppOn: (host: string) => boolean | undefined,
  preferred: string | null,
): string | null {
  const on = hosts.filter((host) => inAppOn(host) === true)
  return preferred && on.includes(preferred) ? preferred : (on[0] ?? null)
}

/**
 * Why a host cannot take a new chat, for the host choice on New chat: away, or too old to have chats; null when it
 * can. A host whose chat setting is not read yet counts as able, and says otherwise when the chat starts.
 */
export function chatHostBlock(online: boolean, inAppOn: boolean | undefined): 'offline' | 'too-old' | null {
  if (!online) return 'offline'
  return inAppOn === false ? 'too-old' : null
}

/**
 * The Chats section's layout. `inAppOn` says whether a host keeps chats in the app: undefined while unknown, when a
 * host's own chats still show as the host listed them.
 */
export function chatsLayout<T>(
  groups: readonly ConversationGroup<T>[],
  hosts: readonly string[],
  inAppOn: (host: string) => boolean | undefined,
  preferred: string | null,
): ChatsLayout<T> {
  const shownGroups = groups.filter((group) => group.kind !== 'in-app' || inAppOn(group.host) !== false)
  const chatHost = chatHostOf(hosts, inAppOn, preferred)
  const heading = chatHost !== null
  const startRow = heading && !shownGroups.some((group) => group.kind === 'in-app')
  return { shown: heading || shownGroups.length > 0, heading, chatHost, startRow, groups: shownGroups }
}
