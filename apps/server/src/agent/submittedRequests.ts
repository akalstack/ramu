import type { Db } from '../db'

/**
 * How long a device's request id is remembered. A phone keeps a message in its outbox while its host is away, for
 * days if need be, and may send it again whenever it comes back, so the memory outlasts any such wait.
 */
const RETAIN_MS = 30 * 86_400_000

/**
 * Messages a device sent with its own request id, so sending one again never queues it twice: not when the first answer
 * was lost, not while the first call is still running, and not after the host restarted in between. The id is kept
 * before the message is handed on; a host that stops in that moment loses the message rather than taking it twice.
 */
export class SubmittedRequests {
  private readonly running = new Map<string, Promise<void>>()
  constructor(
    private readonly db: Db,
    private readonly now: () => number = Date.now,
  ) {}

  /** Runs `submit` the first time `requestId` reaches `sessionId`; a repeat waits for that first call or returns. */
  once(sessionId: string, requestId: string, submit: () => Promise<void>): Promise<void> {
    const key = `${sessionId}\u0000${requestId}`
    const inFlight = this.running.get(key)
    if (inFlight) return inFlight
    const at = this.now()
    this.db.prepare('DELETE FROM agent_submitted_requests WHERE at < ?').run(at - RETAIN_MS)
    const claimed = this.db
      .prepare('INSERT OR IGNORE INTO agent_submitted_requests (session_id, request_id, at) VALUES (?, ?, ?)')
      .run(sessionId, requestId, at)
    if (!claimed.changes) return Promise.resolve()
    // Started after it is registered, so a repeat in the same moment finds it and a failure clears it.
    const work = Promise.resolve()
      .then(submit)
      .catch((error: unknown) => {
        // The host turned it down before taking it, so the same id may come back once the cause is fixed.
        this.db
          .prepare('DELETE FROM agent_submitted_requests WHERE session_id = ? AND request_id = ?')
          .run(sessionId, requestId)
        throw error
      })
      .finally(() => this.running.delete(key))
    this.running.set(key, work)
    return work
  }
}
