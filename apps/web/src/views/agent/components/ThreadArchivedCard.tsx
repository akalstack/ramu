import { useState } from 'react'
import type { AgentEvent } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Archive, CircleCheck, Play } from '@/icons'
import { notifyError } from '../../../chat/Notifications'
import { useHostWriteAccess } from '../../../composer/useHostWriteAccess'
import { t, useLanguage } from '../../../i18n'
import { errorText } from '../../../lib/errors'
import { useHost } from '../../../workspace/HostProvider'
import { useWorkspace } from '../../../workspace/workspace'

/**
 * A thread an agent archived with `thread_archive` or marked done with `thread_done`, with Undo as the sidebar offers
 * it. A thread that did this to itself waits for its turn to end; Undo then keeps it open.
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
  const applied = !undone && (task === undefined || (done ? !!task.doneAt : task.status === 'archived'))
  // Restored or reopened since, from the sidebar or by an agent, reads as undone too.
  const open = !applied && (undone || !event.afterTurn)
  const undo = () => {
    if (!canWrite()) return
    setBusy(true)
    void (done ? host.invoke('tasks.done', event.taskId, false) : host.invoke('tasks.archive', event.taskId, false))
      .then(() => setUndone(true))
      .catch((error) => notifyError(errorText(error), t('Undo')))
      .finally(() => setBusy(false))
  }
  const Icon = done ? CircleCheck : Archive
  const text = open
    ? t('Kept “{0}” open.', { 0: event.title })
    : !applied
      ? done
        ? t('Marks “{0}” done when this turn ends.', { 0: event.title })
        : t('Archives “{0}” when this turn ends.', { 0: event.title })
      : done
        ? event.kind === 'thread-done' && event.reason === 'delivered'
          ? t('Delivered, so “{0}” moved to Done.', { 0: event.title })
          : t('Marked “{0}” done.', { 0: event.title })
        : t('Archived “{0}”.', { 0: event.title })
  return (
    <div className="my-1 flex min-w-0 items-center gap-2 text-caption text-muted-foreground">
      <Icon size={14} className="flex-none" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{text}</span>
      {!open && (
        <Button variant="secondary" size="xs" disabled={busy || viewOnly} onClick={undo}>
          {t('Undo')}
        </Button>
      )}
    </div>
  )
}

/** A thread this one started waited for room on its host and has started by itself since. */
export function ThreadStartedLaterNote({ event }: { event: Extract<AgentEvent, { kind: 'thread-room-started' }> }) {
  useLanguage()
  return (
    <div className="my-1 flex min-w-0 items-center gap-2 text-caption text-muted-foreground">
      <Play size={14} className="flex-none" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{t('“{0}” started.', { 0: event.title })}</span>
    </div>
  )
}
