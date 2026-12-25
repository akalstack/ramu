import { useState } from 'react'
import type { ThreadNoteEvent } from '@ramu/shared/chat/threadCard'
import { Button } from '@/components/desktop-button'
import { notifyError } from '../../../chat/Notifications'
import { useHostWriteAccess } from '../../../composer/useHostWriteAccess'
import { t } from '../../../i18n'
import { errorText } from '../../../lib/errors'
import { useHost } from '../../../workspace/HostProvider'

/** Takes back a thread marked done or archived, as the sidebar does. One that waits for its turn stays open. */
export function useUndoNote() {
  const { invoke } = useHost()
  return (event: ThreadNoteEvent) =>
    invoke(event.kind === 'thread-done' ? 'tasks.done' : 'tasks.archive', event.taskId, false)
}

export function UndoNote({ event, title, onUndone }: { event: ThreadNoteEvent; title: string; onUndone?: () => void }) {
  const undoNote = useUndoNote()
  const { canWrite, viewOnly } = useHostWriteAccess()
  const [busy, setBusy] = useState(false)
  const undo = () => {
    if (!canWrite()) return
    setBusy(true)
    void undoNote(event)
      .then(onUndone)
      .catch((error) => notifyError(errorText(error), t('Undo')))
      .finally(() => setBusy(false))
  }
  return (
    <Button
      variant="ghost"
      size="xs"
      className="font-normal text-muted-foreground"
      disabled={busy || viewOnly}
      aria-label={`${t('Undo')}: ${title}`}
      onClick={undo}
    >
      {t('Undo')}
    </Button>
  )
}
