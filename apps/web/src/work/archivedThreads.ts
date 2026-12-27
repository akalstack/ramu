// The Archived page's rows: each host's archived threads read a page at a time, shown as one list newest first.
import { archivedCursor, archivedOrder, type ArchivedBy, type ArchivedCursor } from '@ramu/shared/archivedThreads'
import { mergedPages } from '@ramu/shared/paging'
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

/**
 * Every host's held archived threads as one list, newest first, without the ones the person just took off it. Rows older
 * than what a host with more has shown wait for its next page, unless it is not `reachable`.
 */
export function archivedRows(
  archives: Readonly<Record<string, HostArchive>>,
  hidden: ReadonlySet<string> = new Set(),
  reachable: (host: string) => boolean = () => true,
): ArchivedRow[] {
  return mergedPages(
    Object.entries(archives).map(([host, archive]) => ({
      items: archive.tasks.map((task) => ({ host, task })),
      next: archive.remaining > 0 && reachable(host) ? 'more' : null,
    })),
    (a, b) => archivedOrder(a.task, b.task),
  ).filter((row) => row.task.status === 'archived' && !hidden.has(archivedRowKey(row.host, row.task.id)))
}

/** Whether any host has archived threads past those held. */
export const moreArchived = (archives: Readonly<Record<string, HostArchive>>) =>
  Object.values(archives).some((archive) => archive.remaining > 0)

/** Who archived a thread, as its row and its bar say it: you or Ramu, else only that it is archived. */
export function archivedByText(by: ArchivedBy | null | undefined) {
  if (by?.kind === 'person') return t('Archived by you')
  if (by?.kind === 'ramu') return t('Archived by Ramu')
  return t('Archived')
}
