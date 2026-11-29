import { outboxFullError } from '../views/agent/lib/messages'
import { outbox } from './outbox'

/**
 * Sends a message written outside a thread's message box through this device's outbox: the thread shows it at once,
 * and it waits for the host, or stays marked with Retry, instead of being lost.
 */
export function sendToThread(host: string, hostName: string, sessionId: string, text: string, taskId?: string): void {
  if (!outbox(host).add(sessionId, text, [], [], taskId)) throw outboxFullError(hostName)
}
