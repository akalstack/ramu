import type { ReactNode } from 'react'
import type { ThreadListRow } from '../sidebar/projects/ThreadList'

/** A page of finished or archived threads with a heading above each day's first thread. */
export function withDayHeadings(
  rows: ThreadListRow[],
  dayOf: (taskId: string) => string,
  heading: (day: string) => ReactNode,
): ThreadListRow[] {
  const out: ThreadListRow[] = []
  let last: string | null = null
  for (const row of rows) {
    if ('taskId' in row) {
      const day = dayOf(row.taskId)
      if (day !== last) out.push({ key: `day:${day}`, heading: true, render: () => heading(day) })
      last = day
    }
    out.push(row)
  }
  return out
}
