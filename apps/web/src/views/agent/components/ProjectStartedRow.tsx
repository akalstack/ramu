import type { AgentEvent } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { MessageCircle } from '@/icons'
import { TranscriptRow } from '../../../chat/TranscriptRow'
import { t, useLanguage } from '../../../i18n'
import { useWorkspace } from '../../../workspace/workspace'

/** The agent started another project, which is on its own from then on; the line opens it. */
export function ProjectStartedRow({ event }: { event: Extract<AgentEvent, { kind: 'project-started' }> }) {
  useLanguage()
  const ws = useWorkspace()
  const task = ws.task(event.taskId)
  const title = task?.title ?? event.title
  const words = event.moved
    ? t('Started the project “{0}”. {1} threads report there now.', { 0: title, 1: event.moved })
    : t('Started the project “{0}”', { 0: title })
  return (
    <TranscriptRow
      label={words}
      role="status"
      icon={<MessageCircle />}
      title={words}
      actions={
        task ? (
          <Button variant="ghost" size="xs" onClick={() => ws.openTask(event.taskId)}>
            {t('Open project')}
          </Button>
        ) : null
      }
    />
  )
}
