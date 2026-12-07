import type { HostDestination } from '@ramu/shared/hostOverview'

/** What an alert is about: a conversation on a host, and the question or approval in it when it asks one. */
export interface Alert {
  host: string
  taskId: string
  sessionId?: string
  requestId?: string
  /** The host's notice behind it, when it has one; a conversation's own is `agent:<session>`. */
  noticeId?: string
}

/**
 * Opens what an alert is about, the same way from a system notification, its toast and its row in the inbox: brings its
 * host on screen and shows the conversation on its own screen (Ramu's chat and topics on the Ramu page, a thread in
 * Threads) at the request it asks about, then clears its notice on that host, which takes its banner, its row and the
 * unread mark with it on every device.
 */
export function openAlert(
  alert: Alert,
  {
    select,
    dismiss,
  }: {
    select: (host: string, destination: HostDestination) => void
    dismiss: (host: string, noticeId: string) => void
  },
): void {
  select(alert.host, {
    kind: 'alert',
    taskId: alert.taskId,
    ...(alert.sessionId ? { sessionId: alert.sessionId } : {}),
    ...(alert.sessionId && alert.requestId ? { requestId: alert.requestId } : {}),
  })
  const notice = alert.noticeId ?? (alert.sessionId ? `agent:${alert.sessionId}` : null)
  if (notice) dismiss(alert.host, notice)
}
