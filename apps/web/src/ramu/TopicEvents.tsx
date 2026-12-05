import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { AgentEvent } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { GitFork } from '@/icons'
import { notifyError } from '../chat/Notifications'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { CONVERSATION_SEPARATOR_CLASS } from '../views/agent/styles'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'

/** The one line Ramu's main chat keeps about a closed topic, from its threads as they stood. */
export function topicClosedLine(event: Extract<AgentEvent, { kind: 'topic-closed' }>): string {
  const working = event.threads.filter((thread) => thread.status === 'running' || thread.status === 'needs-input')
  const failed = event.threads.filter((thread) => thread.status === 'failed').length
  const parts = [
    event.threads.length === 1 ? t('1 thread') : t('{0} threads', { 0: event.threads.length }),
    working.length ? t('{0} still working', { 0: working.length }) : '',
    failed ? t('{0} failed', { 0: failed }) : '',
  ].filter(Boolean)
  return event.threads.length
    ? t('Closed the topic “{0}”: {1}.', { 0: event.title, 1: parts.join(', ') })
    : t('Closed the topic “{0}”.', { 0: event.title })
}

export function TopicClosedNote({ event }: { event: Extract<AgentEvent, { kind: 'topic-closed' }> }) {
  useLanguage()
  return (
    <div className={CONVERSATION_SEPARATOR_CLASS}>
      <span className="min-w-0">{topicClosedLine(event)}</span>
    </div>
  )
}

/**
 * **Start this as a thread** under a message Ramu's chat found to be a separate task: one click starts it, and its card
 * shows in the chat; afterwards the line opens the thread it started.
 */
export function ThreadOffer({
  event,
  sessionId,
}: {
  event: Extract<AgentEvent, { kind: 'thread-offer' }>
  sessionId: string
}) {
  useLanguage()
  const host = useHost()
  const ws = useWorkspace()
  const queries = useQueryClient()
  const { canWrite, viewOnly } = useHostWriteAccess()
  const [busy, setBusy] = useState(false)
  const key = ipcQueryKeyOn(host.id, 'ramuChat.offerState', event.offerId)
  const state = useQuery({
    queryKey: key,
    queryFn: () => queryInvokerFor(host.id)('ramuChat.offerState', event.offerId),
    enabled: host.status !== 'offline',
  })
  const started = state.data?.taskId ?? null
  const start = () => {
    if (!canWrite()) return
    setBusy(true)
    void host
      .invoke('ramuChat.startOffered', sessionId, event.offerId)
      .then((thread) => queries.setQueryData(key, { taskId: thread.taskId }))
      .catch((error) => notifyError(errorText(error), t('Start this as a thread')))
      .finally(() => setBusy(false))
  }
  return (
    <div className="my-1 flex items-center justify-end gap-2 text-caption text-muted-foreground">
      {started ? (
        <Button variant="ghost" size="xs" onClick={() => ws.openTask(started)}>
          <GitFork data-icon="inline-start" />
          {t('Started as a thread · Open')}
        </Button>
      ) : (
        <Button variant="secondary" size="xs" disabled={busy || viewOnly || state.isPending} onClick={start}>
          <GitFork data-icon="inline-start" />
          {event.projectName
            ? t('Start this as a thread in {0}', { 0: event.projectName })
            : t('Start this as a thread')}
        </Button>
      )}
    </div>
  )
}
