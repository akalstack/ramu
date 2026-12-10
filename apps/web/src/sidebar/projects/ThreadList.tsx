import type { ReactNode } from 'react'

/** One row of a long sidebar list: a thread, which names its id for range selection, or a heading above some. */
export type ThreadListRow = { key: string; render: () => ReactNode } & ({ taskId: string } | { heading: true })

/**
 * Every thread the sidebar lists, in the order it shows them, including the rows a long list has not drawn: a list
 * names all its threads on its own element, and rows outside such lists name themselves.
 */
export function listedThreadIds(): string[] {
  const ids: string[] = []
  for (const element of document.querySelectorAll<HTMLElement>('[data-task-rows], [data-task-row]')) {
    const listed = element.dataset.taskRows
    if (listed !== undefined) ids.push(...(JSON.parse(listed) as string[]))
    else if (!element.parentElement?.closest('[data-task-rows]') && element.dataset.taskId)
      ids.push(element.dataset.taskId)
  }
  return [...new Set(ids)]
}
