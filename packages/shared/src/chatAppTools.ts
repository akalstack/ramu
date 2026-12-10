import type { McpChatAppUse, McpScope } from './mcp'
import { CHANNEL_APP_NAMES, type ChannelInfo } from './types/channels'
import type { ManagedSkill } from './types/intelligence'

/**
 * How a server or skill reaches a chat app's threads: every thread has it, it is kept to this app, or this app shares it
 * with projects or other chat apps.
 */
export type ChatAppReach = 'everywhere' | 'only-here' | 'here-and-elsewhere'

/** The place choice for a server or skill that is kept to chosen chat apps, beside '' (everywhere) and project ids. */
export const CHAT_APPS_PLACE = 'chat-apps'

const listed = (scope: McpScope, chatAppId: string) => scope.channels?.find((use) => use.id === chatAppId)

/** How a server reaches a chat app's owner; null when it does not. */
export function serverReach(scope: McpScope, chatAppId: string): ChatAppReach | null {
  if (scope.hostWide) return 'everywhere'
  if (!listed(scope, chatAppId)) return null
  return scope.projectIds.length || (scope.channels?.length ?? 0) > 1 ? 'here-and-elsewhere' : 'only-here'
}

/** How a skill reaches a chat app's threads; null when it does not. A project's own skill never does. */
export function skillReach(
  skill: Pick<ManagedSkill, 'channels' | 'projectId'>,
  chatAppId: string,
): ChatAppReach | null {
  if (skill.channels)
    return skill.channels.includes(chatAppId) ? (skill.channels.length > 1 ? 'here-and-elsewhere' : 'only-here') : null
  return skill.projectId === null ? 'everywhere' : null
}

const tidy = (scope: McpScope, channels: McpChatAppUse[]): McpScope => ({
  projectIds: scope.projectIds,
  hostWide: scope.hostWide,
  ...(channels.length ? { channels } : {}),
})

/** A scope with one chat app added (others off) or left out; an app that stays keeps what others may do there. */
export function withChatApp(scope: McpScope, chatAppId: string, on: boolean): McpScope {
  const rest = (scope.channels ?? []).filter((use) => use.id !== chatAppId)
  return tidy(scope, on ? [...rest, listed(scope, chatAppId) ?? { id: chatAppId, others: false }] : rest)
}

/**
 * Whether people other than a chat app's owner may use a server there. A server every thread has needs an entry only to
 * let others use it, so turning that off drops the entry.
 */
export function withOthers(scope: McpScope, chatAppId: string, others: boolean): McpScope {
  const rest = (scope.channels ?? []).filter((use) => use.id !== chatAppId)
  return tidy(scope, others || !scope.hostWide ? [...rest, { id: chatAppId, others }] : rest)
}

/** Used in this chat app and nowhere else, keeping whether others may use it here. */
export const onlyHere = (scope: McpScope, chatAppId: string): McpScope => ({
  projectIds: [],
  hostWide: false,
  channels: [listed(scope, chatAppId) ?? { id: chatAppId, others: false }],
})

/** The place a scope reads as in a Where choice, with its chat apps: everywhere first, then a project, then chat apps. */
export function placeOfScope(scope: McpScope): { place: string; channels: string[] } {
  const channels = (scope.channels ?? []).map((use) => use.id)
  if (scope.hostWide) return { place: '', channels: [] }
  return { place: scope.projectIds[0] ?? (channels.length ? CHAT_APPS_PLACE : ''), channels }
}

/**
 * The scope for a Where choice: everywhere (keeping only the chat apps that let others use it), one project (keeping
 * the chat apps it is in), or only the chosen chat apps.
 */
export function scopeForPlace(scope: McpScope, place: string, chatAppIds: readonly string[]): McpScope {
  if (place === CHAT_APPS_PLACE)
    return {
      projectIds: [],
      hostWide: false,
      channels: chatAppIds.map((id) => listed(scope, id) ?? { id, others: false }),
    }
  if (!place)
    return tidy(
      { projectIds: [], hostWide: true },
      (scope.channels ?? []).filter((use) => use.others),
    )
  return tidy({ projectIds: [place], hostWide: false }, scope.channels ?? [])
}

/** A chat app as people know it: the app's name, with its account when another app of the same kind is linked. */
export function chatAppName(
  channel: Pick<ChannelInfo, 'id' | 'kind' | 'account'>,
  all: readonly Pick<ChannelInfo, 'id' | 'kind'>[],
): string {
  const app = CHANNEL_APP_NAMES[channel.kind]
  const twin = all.some((other) => other.id !== channel.id && other.kind === channel.kind)
  return twin && channel.account ? `${app} · ${channel.account}` : app
}

/** One server or skill on a chat app's Tools list. */
export interface ChatAppTool {
  kind: 'server' | 'skill'
  id: string
  name: string
  reach: ChatAppReach
  /** Turned on (a server) or active (a skill); a tool kept here can be off without leaving the list. */
  on: boolean
  /** A server's "Others can use this too" in this chat app. */
  others?: boolean
}

interface ServerEntry {
  connection: { id: string; name: string; enabled: boolean; scope: McpScope; split?: unknown }
  connector?: unknown
}

/**
 * A chat app's Tools: the servers and skills its threads use, kept-here ones first, and the ones that could be added. A
 * server or skill that is off and not kept here is left out, as are archived skills and a project's own skills, which
 * belong to that project. Skills every thread has are counted rather than listed, since there are usually many.
 */
export function chatAppTools(
  chatAppId: string,
  servers: readonly ServerEntry[],
  skills: readonly Pick<ManagedSkill, 'id' | 'name' | 'status' | 'projectId' | 'channels'>[],
): {
  tools: ChatAppTool[]
  everywhereSkills: ChatAppTool[]
  addable: { kind: 'server' | 'skill'; id: string; name: string }[]
} {
  const tools: ChatAppTool[] = []
  const everywhereSkills: ChatAppTool[] = []
  const addable: { kind: 'server' | 'skill'; id: string; name: string }[] = []
  for (const { connection, connector } of servers) {
    if (connection.split) continue
    const reach = serverReach(connection.scope, chatAppId)
    const { id, name, enabled } = connection
    if (!reach) {
      if (enabled && !connector) addable.push({ kind: 'server', id, name })
      continue
    }
    if (reach === 'everywhere' && !enabled) continue
    tools.push({
      kind: 'server',
      id,
      name,
      reach,
      on: enabled,
      others: listed(connection.scope, chatAppId)?.others === true,
    })
  }
  for (const skill of skills) {
    if (skill.status === 'archived') continue
    const reach = skillReach(skill, chatAppId)
    const row = { kind: 'skill' as const, id: skill.id, name: skill.name, on: skill.status === 'active' }
    if (!reach) {
      if (skill.channels && row.on) addable.push({ kind: 'skill', id: skill.id, name: skill.name })
      continue
    }
    if (reach === 'everywhere') {
      if (row.on) everywhereSkills.push({ ...row, reach })
      continue
    }
    tools.push({ ...row, reach })
  }
  const rank = (tool: ChatAppTool) => (tool.reach === 'everywhere' ? 1 : 0)
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)
  return {
    tools: tools.sort((a, b) => rank(a) - rank(b) || byName(a, b)),
    everywhereSkills: everywhereSkills.sort(byName),
    addable: addable.sort(byName),
  }
}
