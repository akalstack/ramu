import { useState } from 'react'
import type { AgentEvent } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Archive } from '@/icons'
import { notifyError } from '../../../chat/Notifications'
import { useHostWriteAccess } from '../../../composer/useHostWriteAccess'
import { t, useLanguage } from '../../../i18n'
import { errorText } from '../../../lib/errors'
import { useHost } from '../../../workspace/HostProvider'
import { useWorkspace } from '../../../workspace/workspace'

/**
 * A thread an agent archived with `thread_archive`, with Undo as the sidebar's Archive offers it. A thread that archived
 * itself waits for its turn to end; Undo then keeps it open.
 */
export function ThreadArchivedCard({ event }: { event: Extract<AgentEvent, { kind: 'thread-archived' }> }) {
  useLanguage()
  const host = useHost()
  const ws = useWorkspace()
  const { canWrite, viewOnly } = useHostWriteAccess()
  const [busy, setBusy] = useState(false)
  const [undone, setUndone] = useState(false)
  const status = ws.task(event.taskId)?.status
  const archived = !undone && (status === undefined || status === 'archived')
  // Restored since, from the sidebar or by an agent, reads as undone too.
  const open = !archived && (undone || !event.afterTurn)
  const undo = () => {
    if (!canWrite()) return
    setBusy(true)
    void host
      .invoke('tasks.archive', event.taskId, false)
      .then(() => setUndone(true))
      .catch((error) => notifyError(errorText(error), t('Undo')))
      .finally(() => setBusy(false))
  }
  return (
    <div className="my-1 flex min-w-0 items-center gap-2 text-caption text-muted-foreground">
      <Archive size={14} className="flex-none" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">
        {open
          ? t('Kept “{0}” open.', { 0: event.title })
          : !archived
            ? t('Archives “{0}” when this turn ends.', { 0: event.title })
            : t('Archived “{0}”.', { 0: event.title })}
      </span>
      {!open && (
        <Button variant="secondary" size="xs" disabled={busy || viewOnly} onClick={undo}>
          {t('Undo')}
        </Button>
      )}
    </div>
  )
}
