import { useState } from 'react'
import { GitFork } from '@/icons'
import { isInAppChat } from '@ramu/shared/chat/conversations'
import type { AgentEvent } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { notifyError } from '../../../chat/Notifications'
import { t, useLanguage } from '../../../i18n'
import { TranscriptRow } from '../../../chat/TranscriptRow'
import { errorText } from '../../../lib/errors'
import { useHost } from '../../../workspace/HostProvider'
import { useWorkspace } from '../../../workspace/workspace'

/**
 * Another thread edited the same file in this checkout during this turn. Both keep working; each turn's changes keep
 * only what it wrote, and the file they share stays out of undo. Moving this thread to its own worktree ends the overlap.
 */
export function CheckoutClashCard({
  event,
  sessionId,
  taskId,
  readOnly,
}: {
  event: Extract<AgentEvent, { kind: 'checkout-clash' }>
  sessionId: string
  taskId: string | undefined
  readOnly: boolean
}) {
  useLanguage()
  const ws = useWorkspace()
  const { invoke } = useHost()
  const [moving, setMoving] = useState(false)
  const own = taskId ? ws.task(taskId) : undefined
  // A project has no checkout of its own to move.
  const movable = !readOnly && !(own && isInAppChat(own))
  const title = ws.task(event.taskId)?.title ?? t('Another thread')
  const file = event.path.split(/[\\/]/).at(-1) ?? event.path
  const move = async () => {
    setMoving(true)
    try {
      // The host creates the worktree, copies the uncommitted changes and links both threads in one call.
      const started = await invoke('threads.continueInWorktree', sessionId)
      await ws.refresh()
      ws.openTask(started.taskId)
    } catch (error) {
      notifyError(errorText(error))
    } finally {
      setMoving(false)
    }
  }
  const words = t('“{0}” is also editing {1} in this checkout. Each thread keeps only its own changes.', {
    0: title,
    1: file,
  })
  return (
    <TranscriptRow
      label={words}
      role="status"
      icon={<GitFork />}
      title={words}
      titleText={event.path}
      memoryKey={`checkout-clash:${event.taskId}:${event.path}`}
      actions={
        <>
          <Button variant="ghost" size="xs" onClick={() => ws.openTask(event.taskId)}>
            {t('Open thread')}
          </Button>
          {movable && (
            <Button variant="ghost" size="xs" disabled={moving} onClick={() => void move()}>
              {t('Move to a new worktree')}
            </Button>
          )}
        </>
      }
    >
      <p className="m-0 text-caption text-muted-foreground [overflow-wrap:anywhere]">{words}</p>
    </TranscriptRow>
  )
}
