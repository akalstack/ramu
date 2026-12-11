// The Archived threads page's rows: each host's archived threads read a page at a time, shown as one list newest first.
import {
  archivedByName,
  archivedCursor,
  archivedOrder,
  type ArchivedBy,
  type ArchivedCursor,
} from '@ramu/shared/archivedThreads'
import type { Task } from '@ramu/shared/types'
import { t } from '../i18n'

/** What the page holds of one host's archived threads, and how many more it has. */
export interface HostArchive {
  tasks: Task[]
  remaining: number
}

export interface ArchivedRow {
  host: string
  task: Task
}

export const archivedRowKey = (host: string, taskId: string) => `${host}:${taskId}`

/** A host's next page added to what is held of it; a thread read twice keeps its newer copy. */
export function withArchivedPage(held: HostArchive | undefined, page: HostArchive): HostArchive {
  const fresh = new Set(page.tasks.map((task) => task.id))
  return {
    tasks: [...(held?.tasks ?? []).filter((task) => !fresh.has(task.id)), ...page.tasks].sort(archivedOrder),
    remaining: page.remaining,
  }
}

/** Where a host's next page starts; null when nothing of it is held, so its first page is read. */
export const nextArchivedCursor = (held: HostArchive | undefined): ArchivedCursor | null =>
  held ? archivedCursor(held.tasks) : null

/** Every host's held archived threads as one list, newest first, without the ones the person just took off it. */
export function archivedRows(
  archives: Readonly<Record<string, HostArchive>>,
  hidden: ReadonlySet<string> = new Set(),
): ArchivedRow[] {
  return Object.entries(archives)
    .flatMap(([host, archive]) => archive.tasks.map((task) => ({ host, task })))
    .filter((row) => row.task.status === 'archived' && !hidden.has(archivedRowKey(row.host, row.task.id)))
    .sort((a, b) => archivedOrder(a.task, b.task))
}

/** Whether any host has archived threads past those held. */
export const moreArchived = (archives: Readonly<Record<string, HostArchive>>) =>
  Object.values(archives).some((archive) => archive.remaining > 0)

/**
 * Who archived a thread, as its row and its bar say it: the thread that did (by its current title while it is still
 * here), you, or Ramu; an archive from before this was recorded says only that it is archived.
 */
export function archivedByText(by: ArchivedBy | null | undefined, titleOf: (taskId: string) => string | undefined) {
  const name = archivedByName(by, titleOf)
  if (name.kind === 'thread') return t('Archived by {0}', { 0: name.title })
  if (name.kind === 'person') return t('Archived by you')
  if (name.kind === 'ramu') return t('Archived by Ramu')
  return t('Archived')
}
