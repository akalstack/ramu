import type { Db } from '../db'
import { isConversationThread } from './channelThreads'
import { contextEntries } from './chatContext'
import { instructionsView } from './chatInstructions'
import { NO_PROJECT } from '@ramu/shared/types'

/** What a project is named from beside its messages: names and titles only, and its instructions cut short. */
export interface ProjectHoldings {
  context: string[]
  threads: string[]
  instructions?: string
}

/** What the project held when Ramu last named it, and whether its one later look is spent. */
export interface ProjectNaming {
  threads: number
  repositories: number
  looked?: true
}

/** Kept for a project Ramu named, and removed with it. One named before this has none, so it is never renamed. */
export const projectNamingKey = (taskId: string) => `project-naming:${taskId}`

/** A project's conversation; one that went on in a single repository is a thread like any other. */
export const isProject = (db: Db, taskId: string): boolean =>
  isConversationThread(db, taskId) &&
  !!db.prepare('SELECT 1 FROM tasks WHERE id = ? AND project_id = ?').get(taskId, NO_PROJECT)

const STARTED = `SELECT t.title, l.created_at AS at FROM thread_links l JOIN tasks t ON t.id = l.target_task_id
    WHERE l.source_task_id = ?1
  UNION ALL SELECT r.title, r.created_at AS at FROM remote_threads r
    WHERE r.source_task_id = ?1 AND r.state = 'started' AND r.remote_task_id IS NOT NULL`

export function projectHoldings(db: Db, taskId: string): ProjectHoldings {
  const threads = db.prepare(`SELECT title FROM (${STARTED}) ORDER BY at LIMIT 12`).all(taskId) as { title: string }[]
  const { text } = instructionsView(db, taskId)
  return {
    context: contextEntries(db, taskId).map((entry) => entry.name),
    threads: threads.map(({ title }) => title.slice(0, 120)),
    ...(text ? { instructions: text.slice(0, 1500) } : {}),
  }
}

/** How much a project holds now, by the two things that show it has grown past its first request. */
export function projectSize(db: Db, taskId: string): Pick<ProjectNaming, 'threads' | 'repositories'> {
  const { threads } = db.prepare(`SELECT COUNT(*) AS threads FROM (${STARTED})`).get(taskId) as { threads: number }
  return {
    threads,
    repositories: contextEntries(db, taskId).filter((entry) => entry.kind === 'repository').length,
  }
}

/** Whether a project has its second thread or repository since it was named. */
export const outgrew = (named: ProjectNaming, now: Pick<ProjectNaming, 'threads' | 'repositories'>): boolean =>
  !named.looked && ((named.threads < 2 && now.threads >= 2) || (named.repositories < 2 && now.repositories >= 2))
