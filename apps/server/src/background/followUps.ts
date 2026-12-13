import { randomUUID } from 'node:crypto'
import { FOLLOW_UP_LABEL_MAX, followUpLabel } from '@ramu/shared/chat/followUps'
import type { ChatFollowUp, FiredFollowUp } from '@ramu/shared/types'
import type { Db } from '../db'

/** The most follow-ups one chat keeps waiting at once, and the threads one may wait for. */
const FOLLOW_UPS_MAX = 20
export const FOLLOW_UP_THREADS_MAX = 20
export const FOLLOW_UP_NOTE_MAX = 2000
/** A fired follow-up stays ticked in its checklist this long, then goes. */
const FIRED_KEPT_MS = 60 * 60_000

interface Row {
  id: string
  task_id: string
  note: string
  thread_ids: string
  reported: string
  created_at: number
  label: string | null
}

/** What `add` did: made a follow-up, took the place of one on the same threads, or replaced ones it covers. */
export interface AddedFollowUp {
  followUp: ChatFollowUp
  /** The follow-up on the same threads that now carries the new note, as it was. */
  updated?: ChatFollowUp
  /** Follow-ups still waiting on some of these threads that this one replaced. */
  replaced: ChatFollowUp[]
}

const followUpOf = (row: Row): ChatFollowUp => ({
  id: row.id,
  note: row.note,
  ...(row.label ? { label: row.label } : {}),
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

  /** The follow-ups that fired lately, oldest first: they stay ticked in the chat's checklist for a while. */
  done(taskId: string, now = Date.now()): FiredFollowUp[] {
    return (
      this.db
        .prepare(
          'SELECT id, label, thread_ids, created_at, fired_at FROM chat_follow_ups_done WHERE task_id = ? AND fired_at > ? ORDER BY created_at, rowid',
        )
        .all(taskId, now - FIRED_KEPT_MS) as unknown as {
        id: string
        label: string
        thread_ids: string
        created_at: number
        fired_at: number
      }[]
    ).map((row) => ({
      id: row.id,
      label: row.label,
      threadIds: JSON.parse(row.thread_ids) as string[],
      createdAt: row.created_at,
      firedAt: row.fired_at,
    }))
  }

  private fired(taskId: string, followUp: ChatFollowUp, now = Date.now()): void {
    this.db.prepare('DELETE FROM chat_follow_ups_done WHERE fired_at <= ?').run(now - FIRED_KEPT_MS)
    this.db
      .prepare(
        'INSERT OR REPLACE INTO chat_follow_ups_done (id, task_id, label, thread_ids, created_at, fired_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(
        followUp.id,
        taskId,
        followUpLabel(followUp, this.titles(followUp.threadIds)),
        JSON.stringify(followUp.threadIds),
        followUp.createdAt,
        now,
      )
  }

  /** The titles of the threads a follow-up waits on, so its kept label never only restates one. */
  private titles(threadIds: readonly string[]): string[] {
    if (!threadIds.length) return []
    const rows = this.db
      .prepare(`SELECT title FROM tasks WHERE id IN (${threadIds.map(() => '?').join(', ')})`)
      .all(...threadIds) as { title: string }[]
    return rows.map((row) => row.title)
  }

  /**
   * `reported` names the threads whose final report this chat already has, so they count from the start. A follow-up on
   * the same threads as one still waiting takes its place (new note, label and time), and one whose threads cover those
   * of others still waiting replaces them, so the chat keeps one follow-up per set of threads.
   */
  add(taskId: string, note: string, threadIds: string[], reported: string[], label?: string): AddedFollowUp {
    const text = note.trim()
    const short = label?.trim().slice(0, FOLLOW_UP_LABEL_MAX)
    if (!text) throw new Error('Write the note the follow-up wakes you with.')
    if (text.length > FOLLOW_UP_NOTE_MAX) throw new Error(`Keep the note under ${FOLLOW_UP_NOTE_MAX} characters.`)
    const threads = [...new Set(threadIds)]
    if (!threads.length) throw new Error('Name the threads to wait for.')
    if (threads.length > FOLLOW_UP_THREADS_MAX)
      throw new Error(`A follow-up waits for at most ${FOLLOW_UP_THREADS_MAX} threads.`)
    const waiting = this.list(taskId)
    const same = waiting.find(
      (followUp) =>
        followUp.threadIds.length === threads.length && followUp.threadIds.every((id) => threads.includes(id)),
    )
    const covered = same ? [] : waiting.filter((followUp) => followUp.threadIds.every((id) => threads.includes(id)))
    if (!same && !covered.length && waiting.length >= FOLLOW_UPS_MAX)
      throw new Error(`This thread already waits on ${FOLLOW_UPS_MAX} follow-ups. Cancel one first.`)
    const known = new Set([...reported, ...(same?.reported ?? []), ...covered.flatMap((followUp) => followUp.reported)])
    const done = threads.filter((id) => known.has(id))
    if (done.length === threads.length)
      throw new Error('Each of these threads has already sent its final report. Act on the reports now.')
    const createdAt = Date.now()
    if (same) {
      const followUp: ChatFollowUp = {
        id: same.id,
        note: text,
        ...(short ? { label: short } : {}),
        threadIds: same.threadIds,
        reported: same.threadIds.filter((id) => known.has(id)),
        createdAt,
      }
      this.db
        .prepare('UPDATE chat_follow_ups SET note = ?, label = ?, reported = ?, created_at = ? WHERE id = ?')
        .run(text, short ?? null, JSON.stringify(followUp.reported), createdAt, same.id)
      this.changed()
      return { followUp, updated: same, replaced: [] }
    }
    // A new plan in a chat with nothing left waiting replaces the ticked steps of the last one.
    if (!waiting.length) this.db.prepare('DELETE FROM chat_follow_ups_done WHERE task_id = ?').run(taskId)
    for (const followUp of covered) this.db.prepare('DELETE FROM chat_follow_ups WHERE id = ?').run(followUp.id)
    const followUp: ChatFollowUp = {
      id: randomUUID(),
      note: text,
      ...(short ? { label: short } : {}),
      threadIds: threads,
      reported: done,
      createdAt,
    }
    this.db
      .prepare(
        'INSERT INTO chat_follow_ups (id, task_id, note, thread_ids, reported, created_at, label) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(followUp.id, taskId, followUp.note, JSON.stringify(threads), JSON.stringify(done), createdAt, short ?? null)
    this.changed()
    return { followUp, replaced: covered }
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
        this.fired(taskId, followUp)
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
      if (threadIds.length) this.fired(taskId, { ...followUp, threadIds })
      if (threadIds.length) due.push({ ...followUp, threadIds, reported })
      else cancelled.push(followUp)
    }
    if (touched) this.changed()
    return { due, cancelled }
  }
}
