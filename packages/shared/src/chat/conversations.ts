import { parentThreadId } from '../workThreads'
import { listOrder, type ThreadSort } from './threadOrder'
import { NO_PROJECT, type Task } from '../types/workspace'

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

/**
 * The Chats section's parts, the same on the desktop and the phone. `own`: every host's chats in the app as one list
 * with no heading, the most recently active first. `apps`: each linked chat app's conversations as a group of its own,
 * the most recently active first inside. Either way each chat has the threads that report to it right under it.
 */
export function chatsParts<
  T extends Pick<Task, 'id' | 'lastActiveAt'> & Partial<Pick<Task, 'pinnedAt' | 'position' | 'createdAt'>>,
>(groups: readonly ConversationGroup<T>[], sort: ThreadSort = 'auto'): { own: ChatRow<T>[]; apps: ChatAppPart<T>[] } {
  const byRecency = (list: readonly ConversationGroup<T>[]): ChatRow<T>[] => {
    const chats = list.flatMap((group) => group.tasks.map((task) => ({ task, work: group.work[task.id] ?? [] })))
    const work = new Map(chats.map((chat) => [chat.task, chat.work]))
    const recent = chats.map((chat) => chat.task).sort((a, b) => b.lastActiveAt - a.lastActiveAt)
    return listOrder(recent, sort).flatMap((task) => [
      { task, depth: 0 },
      ...work.get(task)!.map((thread) => ({ task: thread, depth: 1 })),
    ])
  }
  const apps = groups.filter((group) => group.kind === 'chat-app')
  return {
    own: byRecency(groups.filter((group) => group.kind === 'in-app')),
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

/** The threads of a chat app's group that need the person: its conversations and the threads reporting to them. */
export const needingIn = <T extends Pick<Task, 'id'>>(
  rows: readonly ChatRow<T>[],
  needOf: (task: T) => Need,
): string[] => rows.filter((row) => needOf(row.task) === 'needs-you').map((row) => row.task.id)

/**
 * Whether a folded group opens by itself: a thread inside started needing the person since `before` was read. Never on
 * the first read (`before` null), so a group the person folded stays folded when the list is first drawn, and never for
 * one that already needed them when they folded it.
 */
export const newlyNeeding = (before: ReadonlySet<string> | null | undefined, needing: readonly string[]): boolean =>
  !!before && needing.some((id) => !before.has(id))

/**
 * The folded chat app groups to open now, for a list that draws every group from one place: `seen` holds what each
 * group needed at the last read and is brought up to date here.
 */
export function chatAppsToOpen(
  seen: Map<string, ReadonlySet<string>>,
  groups: readonly { key: string; folded: boolean; needing: readonly string[] }[],
): string[] {
  const open = groups
    .filter((group) => group.folded && newlyNeeding(seen.get(group.key), group.needing))
    .map((group) => group.key)
  const shown = new Set(groups.map((group) => group.key))
  for (const key of [...seen.keys()]) if (!shown.has(key)) seen.delete(key)
  for (const group of groups) seen.set(group.key, new Set(group.needing))
  return open
}

/**
 * What a narrowed list keeps of one host's threads: every match, and the chat a match lists under even when the chat
 * itself does not match, with the threads between them, so it stays under that chat instead of moving to the threads
 * below. `tasks` are the listed hosts' threads that may list at all (archived ones apart), so a chat that is gone brings
 * nothing back; all hosts' together, since a chat keeps the threads it started on another one.
 */
export function withTheirChats<T extends ListedTask>(tasks: readonly T[], matches: (task: T) => boolean): T[] {
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const startedOn = new Map(tasks.flatMap((task) => (task.startedElsewhere ?? []).map((id) => [id, task] as const)))
  const kept = new Set<T>()
  for (const task of tasks) {
    if (!matches(task)) continue
    kept.add(task)
    const above = new Set<T>()
    let current: T | undefined = task
    while (current && !above.has(current)) {
      above.add(current)
      const reports: T | undefined = current.reportsTo ? byId.get(current.reportsTo) : undefined
      if (reports && isConversation(reports)) {
        for (const entry of above) kept.add(entry)
        kept.add(reports)
        break
      }
      const parent = parentThreadId({ startedFrom: current.startedFrom })
      const started: T | undefined = parent ? byId.get(parent) : undefined
      if (started && isConversation(started)) {
        for (const entry of above) kept.add(entry)
        kept.add(started)
        break
      }
      const starter: T | undefined = startedOn.get(current.id)
      if (starter && isConversation(starter)) {
        for (const entry of above) kept.add(entry)
        kept.add(starter)
        break
      }
      current = parent ? byId.get(parent) : starter
    }
  }
  return tasks.filter((task) => kept.has(task))
}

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
  /** False with chats off everywhere shown and no chat app conversation: the section is not drawn at all. */
  shown: boolean
  /** The "Chats" heading, with its fold, "+" and menu, while a shown host keeps chats in the app. */
  heading: boolean
  /** The host the section stands for, where Turn off turns chats off: the preferred one when it keeps them. */
  chatHost: string | null
  /** The quiet "Start a chat" row: chats are on and there is none yet. */
  startRow: boolean
  /** A host's chats in the app show only while it keeps them on; a host that cannot say (too old) has none. */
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
 * Why a host cannot take a new chat, for the host choice on New chat: away, or chats turned off there; null when it
 * can. A host whose chat setting is not read yet counts as able, and says otherwise when the chat starts.
 */
export function chatHostBlock(online: boolean, inAppOn: boolean | undefined): 'offline' | 'chats-off' | null {
  if (!online) return 'offline'
  return inAppOn === false ? 'chats-off' : null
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
