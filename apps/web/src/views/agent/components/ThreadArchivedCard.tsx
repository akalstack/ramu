import { useState, type ReactNode } from 'react'
import { leadProvider, threadNote } from '@ramu/shared/chat/threadCard'
import { providerName } from '@ramu/shared/providers/providers'
import type { AgentEvent } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Archive, CircleCheck, Play } from '@/icons'
import { notifyError } from '../../../chat/Notifications'
import { useHostWriteAccess } from '../../../composer/useHostWriteAccess'
import { t, useLanguage } from '../../../i18n'
import { TranscriptRow } from '../../../chat/TranscriptRow'
import { errorText } from '../../../lib/errors'
import { ProviderIcon } from '../../../models/ProviderIcon'
import { useHost } from '../../../workspace/HostProvider'
import { useWorkspace } from '../../../workspace/workspace'

/**
 * A thread Ramu archived or an agent marked done with `thread_done`, with Undo as the sidebar offers it. A thread that
 * marked itself done waits for its turn to end; Undo then keeps it open.
 */
export function ThreadArchivedCard({
  event,
}: {
  event: Extract<AgentEvent, { kind: 'thread-archived' } | { kind: 'thread-done' }>
}) {
  useLanguage()
  const host = useHost()
  const ws = useWorkspace()
  const { canWrite, viewOnly } = useHostWriteAccess()
  const [busy, setBusy] = useState(false)
  const [undone, setUndone] = useState(false)
  const done = event.kind === 'thread-done'
  const task = ws.task(event.taskId)
  const note = threadNote(event, task, undone)
  const undo = () => {
    if (!canWrite()) return
    setBusy(true)
    void (done ? host.invoke('tasks.done', event.taskId, false) : host.invoke('tasks.archive', event.taskId, false))
      .then(() => setUndone(true))
      .catch((error) => notifyError(errorText(error), t('Undo')))
      .finally(() => setBusy(false))
  }
  return (
    <NoteLine taskId={event.taskId} icon={done ? CircleCheck : Archive} text={t(note.text, note.values)}>
      {note.undoable && (
        <Button variant="ghost" size="xs" disabled={busy || viewOnly} onClick={undo}>
          {t('Undo')}
        </Button>
      )}
    </NoteLine>
  )
}

/** One quiet line about a thread, led by its provider's mark, or what happened to it where the provider is unknown. */
function NoteLine({
  taskId,
  icon: Icon,
  text,
  children,
}: {
  taskId: string
  icon: typeof Play
  text: string
  children?: ReactNode
}) {
  const provider = leadProvider(useWorkspace().task(taskId))
  return (
    <TranscriptRow
      label={text}
      role="note"
      icon={
        provider ? (
          <span title={providerName(provider)}>
            <ProviderIcon provider={provider} size={14} />
          </span>
        ) : (
          <Icon />
        )
      }
      title={text}
      actions={children}
    />
  )
}

/** A thread this one started waited for room on its host and has started by itself since. */
export function ThreadStartedLaterNote({ event }: { event: Extract<AgentEvent, { kind: 'thread-room-started' }> }) {
  useLanguage()
  const note = threadNote(event, undefined)
  return <NoteLine taskId={event.taskId} icon={Play} text={t(note.text, note.values)} />
}
