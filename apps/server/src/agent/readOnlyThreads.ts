import type { Db } from '../db'

/**
 * Threads that may only read, whatever access the person's defaults give: runs of a read-only routine, and later review
 * threads and requests from a channel's **Can ask** senders. Kept on the host, so the rule holds across restarts and
 * every session the thread starts.
 */
const key = (taskId: string) => `read-only-thread:${taskId}`

export function markReadOnly(db: Db, taskId: string): void {
  db.prepare(
    'INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
  ).run(key(taskId), 'true')
}

export function isReadOnlyThread(db: Db, taskId: string): boolean {
  return Boolean(db.prepare('SELECT 1 FROM app_state WHERE key = ?').get(key(taskId)))
}

/** A thread started only to run the project's checks (`checkWith`): done and archived once it has reported. */
const checkRunKey = (taskId: string) => `check-run-thread:${taskId}`

export function markCheckRun(db: Db, taskId: string): void {
  db.prepare(
    'INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
  ).run(checkRunKey(taskId), 'true')
}

export function isCheckRun(db: Db, taskId: string): boolean {
  return Boolean(db.prepare('SELECT 1 FROM app_state WHERE key = ?').get(checkRunKey(taskId)))
}

/**
 * A helper: a thread another thread's agent started on a model it named (`@model`), to answer one request. It launches
 * light (Ramu's own MCP server and a short fixed prompt) and its final answer goes straight back to the thread that
 * asked.
 */
const helperKey = (taskId: string) => `helper-thread:${taskId}`

export function markHelper(db: Db, taskId: string): void {
  db.prepare(
    'INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
  ).run(helperKey(taskId), 'true')
}

export function isHelperThread(db: Db, taskId: string): boolean {
  return Boolean(db.prepare('SELECT 1 FROM app_state WHERE key = ?').get(helperKey(taskId)))
}

/**
 * A helper does one piece of work for the thread that started it. Agents it started in turn would run out of that
 * thread's sight and multiply its cost, so a helper is given no tool that starts one, and this refuses any that slips
 * through.
 */
export function refuseInHelper(db: Db, taskId: string): void {
  if (isHelperThread(db, taskId))
    throw new Error(
      'You are a helper: do this work yourself and answer the thread that started you. Helpers do not start threads, helpers or other agents.',
    )
}

/** A deleted thread leaves no marker behind. */
export function forgetReadOnly(db: Db, taskId: string): void {
  db.prepare('DELETE FROM app_state WHERE key IN (?, ?, ?)').run(key(taskId), checkRunKey(taskId), helperKey(taskId))
}
