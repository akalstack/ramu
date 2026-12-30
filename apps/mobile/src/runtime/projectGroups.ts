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
import { isArchivedThread } from '@ramu/shared/archivedThreads'
import { isInAppChat, isUnwrittenChat } from '@ramu/shared/chat/conversations'
import { askHosts } from '@ramu/shared/chat/tidyUp'
import type { Store } from './store'
import { showError, showToast } from './toast'
import type { ThreadArchiving } from '../components/threadRoutines'
import { ActionCancelled } from '@ramu/shared/chat/pendingChanges'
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

export const newGroupId = () => `group-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

/** Puts a project in a group by this name, made now unless there is one. */
export function moveToNewGroup(store: () => GroupStore, project: Chat, name: string) {
  const group = groupNamed(groupsOf(store().chats), name, { id: newGroupId(), at: Date.now() })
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

/** The projects Tidy up sorts, over every host this phone knows. */
export const tidiedProjects = (chats: readonly Chat[]): Chat[] =>
  chats.filter((chat) => isInAppChat(chat) && !isArchivedThread(chat) && !isUnwrittenChat(chat))

export interface TidyAnswer {
  /** The projects as they were when they were sent, which the preview and Undo go by. */
  projects: Chat[]
  suggested: Awaited<ReturnType<typeof askHosts<Chat>>>['suggested']
  /** Hosts left out, with why. */
  notes: { host: string; text: string }[]
}

/** Asks every host that can group about its own projects. */
export async function askTidyUp(store: () => GroupStore): Promise<TidyAnswer> {
  const say = (text: string) => translate(store().language, text)
  const projects = tidiedProjects(store().chats)
  const old = say('Update Ramu on that computer to group its projects.')
  const hosts = new Map<string, Map<string, Chat>>()
  const notes = new Map<string, string>()
  for (const project of projects) {
    const host = project.computerId
    if (!store().isOnline(host)) notes.set(host, say('This host is offline, so its projects stay as they are.'))
    else if (!keepsGroups(project)) notes.set(host, old)
    else hosts.set(host, (hosts.get(host) ?? new Map<string, Chat>()).set(project.taskId, project))
  }
  const { suggested, failed } = await askHosts(hosts, (host) => store().invoke(host, 'projects.suggestGroups'))
  for (const [host, error] of failed) {
    const message = error instanceof Error ? error.message : String(error)
    notes.set(host, message.includes('Unknown method') ? old : say(message))
  }
  return { projects, suggested, notes: [...notes].map(([host, text]) => ({ host, text })) }
}

/** What Tidy up's preview was left at: the groups it changes and the projects it archives, with one Undo for both. */
export function applyTidyUp(
  store: () => GroupStore,
  changes: readonly GroupChange<Chat>[],
  archive: readonly Chat[],
  confirm: (projects: readonly Chat[]) => Promise<ThreadArchiving | null>,
) {
  const before = changes.map(({ project }) => ({ project, group: project.group ?? null }))
  // One question for all of them, wherever they are; keeping them leaves only the groups changed.
  const asked = archive.length ? confirm(archive) : null
  const setArchived = (archived: boolean) =>
    Promise.all(
      archive.map((chat) =>
        store()
          .changeChat(
            chat.id,
            { status: archived ? 'archived' : 'idle' },
            async () => {
              const archiving = await asked
              if (!archiving) throw new ActionCancelled()
              await archiving[archived ? 'archive' : 'undo'](chat)
            },
            'archive',
          )
          .catch((error: unknown) => {
            if (!(error instanceof ActionCancelled)) showError(error instanceof Error ? error.message : String(error))
          }),
      ),
    )
  if (changes.length) saveGroups(store, changes)
  const archived = setArchived(true)
  showToast(translate(store().language, 'Projects tidied up'), {
    label: 'undo',
    run: () => {
      if (before.length) saveGroups(store, before)
      void archived.then(() => setArchived(false))
    },
  })
}
