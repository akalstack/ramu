import type { Db } from '../db'

/**
 * How long a device's request id is remembered. A phone keeps a message in its outbox while its host is away, for
 * days if need be, and may send it again whenever it comes back, so the memory outlasts any such wait.
 */
const RETAIN_MS = 30 * 86_400_000

/**
 * Messages a device sent with its own request id, so sending one again never queues it twice: not when the first answer
 * was lost, not while the first call is still running, and not after the host restarted. The id is kept once the
 * message is queued: a host that stops in that moment may take it twice, which the person can see and remove, rather
 * than lose words they never see again.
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
    const taken = this.db
      .prepare('SELECT 1 FROM agent_submitted_requests WHERE session_id = ? AND request_id = ?')
      .get(sessionId, requestId)
    if (taken) return Promise.resolve()
    // Registered before it starts, so a repeat in the same moment waits for this call instead of making its own.
    const work = Promise.resolve()
      .then(submit)
      .then(() => {
        this.db
          .prepare('INSERT OR IGNORE INTO agent_submitted_requests (session_id, request_id, at) VALUES (?, ?, ?)')
          .run(sessionId, requestId, this.now())
      })
      .finally(() => this.running.delete(key))
    this.running.set(key, work)
    return work
  }
}
