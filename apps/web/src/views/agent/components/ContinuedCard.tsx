import { useState } from 'react'
import { ArrowUpRight } from '@/icons'
import { broughtBack, latestReply } from '@ramu/shared/continuation'
import { isConversation } from '@ramu/shared/chat/conversations'
import type { AgentEvent } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { offerThreadUndo } from '../../../sidebar/projects/threadUndo'
import { notifyError } from '../../../chat/Notifications'
import { t, useLanguage } from '../../../i18n'
import { invokeOn } from '../../../ipc'
import { TranscriptRow } from '../../../chat/TranscriptRow'
import { errorText } from '../../../lib/errors'
import { sendToThread } from '../../../composer/sendToThread'
import { useHost, useHostConnection } from '../../../workspace/HostProvider'
import { useHostSelection } from '../../../workspace/HostSelection'
import { useComputers } from '../../../workspace/computers'
import { useWorkspaceActions } from '../../../workspace/workspace'

/** Links the original to its continuation. Nothing comes back or gets archived unless the person asks. */
export function ContinuedCard({
  event,
  sessionId,
  taskId,
}: {
  event: Extract<AgentEvent, { kind: 'continued' }>
  sessionId: string
  taskId?: string
}) {
  useLanguage()
  const { invoke, id } = useHost()
  const { name } = useHostConnection()
  const { select } = useHostSelection()
  // A host that took the thread over names itself by its durable id, which this device knows its own way.
  const target =
    useComputers()?.computers.find((computer) => computer.id === event.hostId || computer.hostId === event.hostId)
      ?.id ?? event.hostId
  const ws = useWorkspaceActions()
  const [busy, setBusy] = useState(false)
  const bringBack = async () => {
    setBusy(true)
    const own = taskId ? ws.task(taskId) : undefined
    const chat = !!own && isConversation(own)
    try {
      const sessions = await invokeOn(target, 'agent.list', event.taskId)
      const session = sessions.at(-1)
      if (!session) throw new Error(chat ? t('That chat has no agent.') : t('That thread has no agent.'))
      if (['starting', 'running', 'needs-input'].includes(session.state))
        throw new Error(chat ? t('That chat is still working.') : t('That thread is still working.'))
      const { events } = await invokeOn(target, 'agent.tail', session.id)
      const reply = latestReply(events)
      if (!reply) throw new Error(chat ? t('That chat has no reply yet.') : t('That thread has no reply yet.'))
      sendToThread(id, name, sessionId, broughtBack(event.host, reply, chat), taskId)
    } catch (error) {
      notifyError(errorText(error))
    } finally {
      setBusy(false)
    }
  }
  const archive = () => {
    if (!taskId) return
    const change = (archived: boolean) => invoke('tasks.archive', taskId, archived)
    void change(true).then(
      () => offerThreadUndo('archived', 1, () => change(false)),
      (error) => notifyError(errorText(error)),
    )
  }
  return (
    <TranscriptRow
      label={t('Continued on {0}', { 0: event.host })}
      role="status"
      icon={<ArrowUpRight />}
      title={t('Continued on {0}', { 0: event.host })}
      actions={
        <>
          <Button
            variant="ghost"
            size="xs"
            disabled={!event.taskId}
            onClick={() => select(target, { kind: 'task', taskId: event.taskId })}
          >
            {t('Open')}
          </Button>
          <Button variant="ghost" size="xs" disabled={busy || !event.taskId} onClick={() => void bringBack()}>
            {t('Bring back result')}
          </Button>
          {taskId && (
            <Button variant="ghost" size="xs" onClick={archive}>
              {t('Archive')}
            </Button>
          )}
        </>
      }
    />
  )
}
