import { translate } from '@ramu/shared/i18n'
import {
  groupNamed,
  groupsByHost,
  keepsGroups,
  projectGroups,
  renamedGroup,
  reorderedGroups,
  ungrouped,
  type GroupChange,
  type ProjectGroupList,
} from '@ramu/shared/chat/projectGroups'
import { isInAppChat } from '@ramu/shared/chat/conversations'
import type { Store } from './store'
import { showError, showToast } from './toast'
import type { Chat } from './types'

type GroupStore = Pick<Store, 'chats' | 'changeChat' | 'invoke' | 'isOnline' | 'language'>

/** The person's groups over every host this phone knows, in their order. */
export const groupsOf = (chats: readonly Chat[]): ProjectGroupList<Chat>[] => projectGroups(chats.filter(isInAppChat))

/**
 * Saves the changes with each project's host. The rows move at once; a refusal puts them back and says why, and a
 * project whose host is away keeps what it had.
 */
export function saveGroups(store: () => GroupStore, changes: readonly GroupChange<Chat>[]) {
  const failed = (message: string) => showError(translate(store().language, message))
  const old = 'Update Ramu on that computer to group its projects.'
  const ready = changes.filter(({ project }) => store().isOnline(project.computerId) && keepsGroups(project))
  if (changes.some(({ project }) => !keepsGroups(project))) failed(old)
  else if (ready.length < changes.length) failed('Projects on a host that is offline stay as they were.')
  const rows = new Map(ready.map(({ project }) => [`${project.computerId}:${project.taskId}`, project.id]))
  const hosts = groupsByHost(
    ready,
    (project) => project.computerId,
    (project) => project.taskId,
  )
  for (const [host, groups] of hosts) {
    let saved: Promise<unknown> | undefined
    const call = () => (saved ??= store().invoke(host, 'tasks.group', groups))
    void Promise.all(
      groups.map(([taskId, group]) => store().changeChat(rows.get(`${host}:${taskId}`)!, { group }, call)),
    ).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      failed(message.includes('Unknown method') ? old : message)
    })
  }
}

const find = (store: () => GroupStore, id: string) => groupsOf(store().chats).find(({ group }) => group.id === id)

/** Puts a project in a group, or takes it out of the one it is in. */
export function moveToGroup(store: () => GroupStore, project: Chat, groupId: string | null) {
  const group = groupId === null ? null : find(store, groupId)?.group
  if (group !== undefined && (project.group?.id ?? null) !== groupId) saveGroups(store, [{ project, group }])
}

const groupId = () => `group-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

/** Puts a project in a group by this name, made now unless there is one. */
export function moveToNewGroup(store: () => GroupStore, project: Chat, name: string) {
  const group = groupNamed(groupsOf(store().chats), name, { id: groupId(), at: Date.now() })
  if (group) saveGroups(store, [{ project, group }])
}

export function renameGroup(store: () => GroupStore, id: string, name: string) {
  const known = find(store, id)
  if (known) saveGroups(store, renamedGroup(known, name, Date.now()))
}

/** The group goes and its projects stay, with a way back. */
export function removeGroup(store: () => GroupStore, id: string) {
  const known = find(store, id)
  if (!known) return
  const before = known.projects.map((project) => ({ project, group: project.group! }))
  saveGroups(store, ungrouped(known))
  showToast(translate(store().language, 'Ungrouped {0}', { 0: known.group.name }), {
    label: 'undo',
    run: () => saveGroups(store, before),
  })
}

/** The group a step up or down from this one, which it changes places with; undefined at either end. */
export function groupBeside(groups: readonly ProjectGroupList<unknown>[], id: string, by: -1 | 1): string | undefined {
  const at = groups.findIndex(({ group }) => group.id === id)
  return at < 0 ? undefined : groups[at + by]?.group.id
}

export function swapGroups(store: () => GroupStore, from: string, to: string) {
  saveGroups(store, reorderedGroups(groupsOf(store().chats), from, to, Date.now()))
}
