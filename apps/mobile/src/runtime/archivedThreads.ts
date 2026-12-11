// Archived threads on the phone: kept out of every list, read a page at a time on the Archived threads screen, and held
// only while one is open. No React Native in here.
import {
  archivedByName,
  archivedCursor,
  archivedOrder,
  isArchivedThread,
  type ArchivedBy,
  type ArchivedCursor,
} from '@ramu/shared/archivedThreads'
import type { TranslationValues } from '@ramu/shared/i18n'
import type { Task } from '@ramu/shared/types'

/**
 * The host's listed threads the phone holds: every one that is not archived, and the archived ones it was asked to keep
 * (open on screen, opened by a link or from the Archived threads screen). An archived thread is never listed, but one
 * that is open stays, so it does not turn into "not found" when an agent archives it.
 */
export function heldThreads<T extends { id: string; status: string }>(tasks: readonly T[], keep: Iterable<string>) {
  const kept = new Set(keep)
  return tasks.filter((task) => !isArchivedThread(task) || kept.has(task.id))
}

/** One host's archived threads read so far, and how many it has after them. */
export interface ArchivedHostPages {
  tasks: Task[]
  remaining: number
}

export interface ArchivedRow {
  key: string
  hostId: string
  task: Task
}

/** Adds a page read from a host: the first page replaces what was held, a later one follows it. */
export function withArchivedPage(
  pages: Readonly<Record<string, ArchivedHostPages>>,
  hostId: string,
  page: { tasks: Task[]; remaining: number },
  first: boolean,
): Record<string, ArchivedHostPages> {
  const held = first ? [] : (pages[hostId]?.tasks ?? [])
  const ids = new Set(held.map((task) => task.id))
  return {
    ...pages,
    [hostId]: { tasks: [...held, ...page.tasks.filter((task) => !ids.has(task.id))], remaining: page.remaining },
  }
}

/** Where a host's next page starts; null when it has none left to read. */
export function nextArchivedCursor(pages: ArchivedHostPages | undefined): ArchivedCursor | null {
  if (!pages?.remaining) return null
  return archivedCursor(pages.tasks)
}

/**
 * Every host's archived threads as one list, newest archived first, without those `hidden` names (unarchived or deleted
 * here a moment ago, which their Undo may bring back).
 */
export function archivedRows(
  pages: Readonly<Record<string, ArchivedHostPages>>,
  hidden: ReadonlySet<string> = new Set(),
): ArchivedRow[] {
  return Object.entries(pages)
    .flatMap(([hostId, held]) => held.tasks.map((task) => ({ key: `${hostId}:${task.id}`, hostId, task })))
    .filter((row) => !hidden.has(row.key) && isArchivedThread(row.task))
    .sort((a, b) => archivedOrder(a.task, b.task))
}

/** Whether any host has archived threads left to read. */
export const moreArchived = (pages: Readonly<Record<string, ArchivedHostPages>>) =>
  Object.values(pages).some((held) => held.remaining > 0)

/**
 * "Archived by …" for a row and for the bar an archived thread opens with: the archiving thread by name, "you", Ramu,
 * or plain "Archived" when it was not recorded.
 */
export function archivedByText(
  by: ArchivedBy | null | undefined,
  titleOf: (taskId: string) => string | undefined,
  say: (text: string, values?: TranslationValues) => string,
): string {
  const name = archivedByName(by, titleOf)
  if (name.kind === 'thread') return say('Archived by {0}', { 0: name.title })
  if (name.kind === 'person') return say('Archived by you')
  if (name.kind === 'ramu') return say('Archived by Ramu')
  return say('Archived')
}
