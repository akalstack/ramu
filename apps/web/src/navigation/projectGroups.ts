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
import type { ProjectGroup } from '@ramu/shared/types'
import { notify } from '@/components/app-toaster'
import { notifyError } from '../chat/Notifications'
import { confirmArchive } from '../chat/ThreadRoutinesDialog'
import { ActionCancelled } from '@ramu/shared/chat/pendingChanges'
import { TOAST_MS } from '../chat/notificationCenter'
import { t } from '../i18n'
import { invokerFor } from '../ipc'
import { errorText, isOlderServiceError } from '../lib/errors'
import type { HostThreads } from '../work/hostThreads'

/** A project as its group knows it: on its host, with the store that shows a change at once. */
export interface GroupedProject {
  id: string
  host: string
  store: HostThreads['store']
  title: string
  group?: ProjectGroup | null
}

let projects: readonly GroupedProject[] = []

/**
 * Every host's projects as the sidebar last read them, whatever it is narrowed to. A menu reads them when it opens, so a
 * row, and a thread's own title, offer the groups of every host without following each one.
 */
export const setGroupedProjects = (sources: readonly HostThreads[]) => {
  projects = groupedProjects(sources)
}

export const groupedProjects = (sources: readonly HostThreads[]): GroupedProject[] =>
  sources.flatMap(({ host, store, tasks }) =>
    tasks
      .filter((task) => isInAppChat(task) && !isArchivedThread(task) && !isUnwrittenChat(task))
      .map(({ id, title, group }) => ({ id, host, store, title, group })),
  )

/** How many projects the sidebar last read, over every host. */
export const projectCount = () => projects.length

/** The person's groups over every host, in their order. */
export const allGroups = (): ProjectGroupList<GroupedProject>[] => projectGroups(projects)

const find = (groupId: string) => allGroups().find(({ group }) => group.id === groupId)

/**
 * Saves the changes with each project's host. The rows move at once; a refusal puts them back and says why, and a
 * project whose host is away keeps what it had.
 */
async function save(changes: GroupChange<GroupedProject>[]): Promise<void> {
  const failed = (reason: string) => notifyError(reason, t('Group'))
  const ready = changes.filter(({ project }) => project.store && keepsGroups(project))
  if (changes.some(({ project }) => project.store && !keepsGroups(project)))
    failed(t('Update Ramu on that computer to group its projects.'))
  else if (ready.length < changes.length) failed(t('Projects on a host that is offline stay as they were.'))
  const stores = new Map(ready.map(({ project }) => [project.host, project.store!]))
  const hosts = groupsByHost(
    ready,
    (project) => project.host,
    (project) => project.id,
  )
  await Promise.all(
    [...hosts].map(([host, groups]) => {
      let saved: Promise<unknown> | undefined
      const call = () => (saved ??= invokerFor(host)('tasks.group', groups))
      return Promise.all(groups.map(([id, group]) => stores.get(host)!.changeThread(id, { group }, call))).catch(
        (reason: unknown) =>
          failed(
            isOlderServiceError(reason) ? t('Update Ramu on that computer to group its projects.') : errorText(reason),
          ),
      )
    }),
  )
}

const projectOf = (id: string) => projects.find((project) => project.id === id)

/** Puts a project in a group, or takes it out of the one it is in. */
export function moveToGroup(projectId: string, groupId: string | null) {
  const project = projectOf(projectId)
  const group = groupId === null ? null : find(groupId)?.group
  if (!project || group === undefined || (project.group?.id ?? null) === groupId) return
  void save([{ project, group }])
}

/** Puts a project in a group by this name, made now unless there is one. */
export function moveToNewGroup(projectId: string, name: string) {
  const project = projectOf(projectId)
  const group = groupNamed(allGroups(), name, { id: crypto.randomUUID(), at: Date.now() })
  if (project && group) void save([{ project, group }])
}

export function renameGroup(groupId: string, name: string) {
  const group = find(groupId)
  if (group) void save(renamedGroup(group, name, Date.now()))
}

export function reorderGroups(from: string, to: string) {
  void save(reorderedGroups(allGroups(), from, to, Date.now()))
}

/** The group goes and its projects stay, with a way back. */
export function removeGroup(groupId: string) {
  const known = find(groupId)
  if (!known) return
  const before = known.projects.map((project) => ({ project, group: project.group! }))
  void save(ungrouped(known))
  notify.add({
    timeout: TOAST_MS.info,
    title: t('Ungrouped {0}', { 0: known.group.name }),
    actionProps: { children: t('Undo'), onClick: () => void save(before) },
  })
}

/** What Tidy up's preview was left at: the groups it changes and the projects it archives, with one Undo for both. */
export function applyTidyUp(changes: GroupChange<GroupedProject>[], archive: readonly GroupedProject[]) {
  const before = changes.map(({ project }) => ({ project, group: project.group ?? null }))
  const threadOf = ({ id, host }: GroupedProject) => ({ call: invokerFor(host), taskId: id })
  // One question for all of them, wherever they are; keeping them leaves only the groups changed.
  const asked = archive.length ? confirmArchive(archive.map(threadOf)) : null
  const setArchived = (archived: boolean) =>
    Promise.all(
      archive.map((project) =>
        project.store
          ?.changeThread(
            project.id,
            { status: archived ? 'archived' : 'idle' },
            async () => {
              const archiving = await asked
              if (!archiving) throw new ActionCancelled()
              await archiving[archived ? 'archive' : 'undo'](threadOf(project))
            },
            'archive',
          )
          .then(
            () => true,
            (reason: unknown) => {
              if (!(reason instanceof ActionCancelled)) notifyError(errorText(reason), t('Tidy up'))
              return false
            },
          ),
      ),
    )
  if (changes.length) void save(changes)
  const archived = setArchived(true)
  notify.add({
    timeout: TOAST_MS.info,
    title: t('Projects tidied up'),
    actionProps: {
      children: t('Undo'),
      onClick: () => {
        if (before.length) void save(before)
        void archived.then(() => setArchived(false))
      },
    },
  })
}
