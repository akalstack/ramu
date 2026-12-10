import { randomUUID } from 'node:crypto'
import type { ChatFollowUp } from '@ramu/shared/types'
import type { Db } from '../db'

/** The most follow-ups one chat keeps waiting at once, and the threads one may wait for. */
const FOLLOW_UPS_MAX = 20
export const FOLLOW_UP_THREADS_MAX = 20
export const FOLLOW_UP_NOTE_MAX = 2000

interface Row {
  id: string
  task_id: string
  note: string
  thread_ids: string
  reported: string
  created_at: number
}

const followUpOf = (row: Row): ChatFollowUp => ({
  id: row.id,
  note: row.note,
  threadIds: JSON.parse(row.thread_ids) as string[],
  reported: JSON.parse(row.reported) as string[],
  createdAt: row.created_at,
})

/**
 * Follow-ups: a note a thread leaves itself for when a set of threads it started have all sent their final report.
 * Nothing runs on a timer: the report that completes the set carries the note, so the thread wakes once, with every
 * thread's outcome in, and acts on it.
 */
export class FollowUps {
  constructor(
    private readonly db: Db,
    private readonly changed: () => void,
  ) {}

  list(taskId: string): ChatFollowUp[] {
    return (
      this.db
        .prepare('SELECT * FROM chat_follow_ups WHERE task_id = ? ORDER BY created_at, rowid')
        .all(taskId) as unknown as Row[]
    ).map(followUpOf)
  }

  /** `reported` names the threads whose final report this chat already has, so they count from the start. */
  add(taskId: string, note: string, threadIds: string[], reported: string[]): ChatFollowUp {
    const text = note.trim()
    if (!text) throw new Error('Write the note the follow-up wakes you with.')
    if (text.length > FOLLOW_UP_NOTE_MAX) throw new Error(`Keep the note under ${FOLLOW_UP_NOTE_MAX} characters.`)
    const threads = [...new Set(threadIds)]
    if (!threads.length) throw new Error('Name the threads to wait for.')
    if (threads.length > FOLLOW_UP_THREADS_MAX)
      throw new Error(`A follow-up waits for at most ${FOLLOW_UP_THREADS_MAX} threads.`)
    if (this.list(taskId).length >= FOLLOW_UPS_MAX)
      throw new Error(`This thread already waits on ${FOLLOW_UPS_MAX} follow-ups. Cancel one first.`)
    const done = threads.filter((id) => reported.includes(id))
    if (done.length === threads.length)
      throw new Error('Each of these threads has already sent its final report. Act on the reports now.')
    const followUp: ChatFollowUp = {
      id: randomUUID(),
      note: text,
      threadIds: threads,
      reported: done,
      createdAt: Date.now(),
    }
    this.db
      .prepare(
        'INSERT INTO chat_follow_ups (id, task_id, note, thread_ids, reported, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(followUp.id, taskId, followUp.note, JSON.stringify(threads), JSON.stringify(done), followUp.createdAt)
    this.changed()
    return followUp
  }

  /** Cancels a follow-up, only from the chat it belongs to when `taskId` is given. */
  cancel(id: string, taskId?: string): boolean {
    const removed = taskId
      ? this.db.prepare('DELETE FROM chat_follow_ups WHERE id = ? AND task_id = ?').run(id, taskId)
      : this.db.prepare('DELETE FROM chat_follow_ups WHERE id = ?').run(id)
    if (removed.changes) this.changed()
    return removed.changes > 0
  }

  /**
   * A thread's final report reached the chat `taskId`. Returns the follow-ups it completes, which are removed: each
   * fires once. `gone` says a thread was archived or deleted, so it will send no report and is not waited for.
   */
  reported(taskId: string, threadId: string, gone: (threadId: string) => boolean): ChatFollowUp[] {
    const due: ChatFollowUp[] = []
    let touched = false
    for (const followUp of this.list(taskId)) {
      if (!followUp.threadIds.includes(threadId)) continue
      touched = true
      const reported = [...new Set([...followUp.reported, threadId])]
      if (followUp.threadIds.every((id) => reported.includes(id) || gone(id))) {
        this.db.prepare('DELETE FROM chat_follow_ups WHERE id = ?').run(followUp.id)
        due.push({ ...followUp, reported })
      } else
        this.db
          .prepare('UPDATE chat_follow_ups SET reported = ? WHERE id = ?')
          .run(JSON.stringify(reported), followUp.id)
    }
    if (touched) this.changed()
    return due
  }

  /**
   * A thread stops reporting to the chat `taskId`, so its follow-ups stop waiting on it and none waits forever. One
   * that waited on it alone is cancelled; one whose other threads have all reported (or are `gone`) is due now. Both
   * are removed and returned; the rest wait on their other threads.
   */
  drop(
    taskId: string,
    threadId: string,
    gone: (threadId: string) => boolean,
  ): { due: ChatFollowUp[]; cancelled: ChatFollowUp[] } {
    const due: ChatFollowUp[] = []
    const cancelled: ChatFollowUp[] = []
    let touched = false
    for (const followUp of this.list(taskId)) {
      if (!followUp.threadIds.includes(threadId)) continue
      touched = true
      const threadIds = followUp.threadIds.filter((id) => id !== threadId)
      const reported = followUp.reported.filter((id) => id !== threadId)
      if (threadIds.length && !threadIds.every((id) => reported.includes(id) || gone(id))) {
        this.db
          .prepare('UPDATE chat_follow_ups SET thread_ids = ?, reported = ? WHERE id = ?')
          .run(JSON.stringify(threadIds), JSON.stringify(reported), followUp.id)
        continue
      }
      this.db.prepare('DELETE FROM chat_follow_ups WHERE id = ?').run(followUp.id)
      if (threadIds.length) due.push({ ...followUp, threadIds, reported })
      else cancelled.push(followUp)
    }
    if (touched) this.changed()
    return { due, cancelled }
  }
}
