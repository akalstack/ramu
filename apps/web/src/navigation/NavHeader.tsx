// What a thread's header adds for where it was opened from: a link to its home.
import { placeThread } from '@ramu/shared/navigation'
import type { Task } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../i18n'
import { useWorkspace } from '../workspace/workspace'
import { hereOrigin, NO_ORIGIN, openThread } from './openThread'

/** After the title, for a thread opened from Needs you: a quiet link to where it lives, its thread list. */
export function ShowInLink({ task }: { task: Task }) {
  useLanguage()
  const ws = useWorkspace()
  const placement = placeThread({ thread: { taskId: task.id }, origin: hereOrigin(ws) })
  if (placement.header.kind !== 'show-in') return null
  return (
    <Button
      variant="ghost"
      size="xs"
      className="flex-none text-muted-foreground hover:text-foreground [-webkit-app-region:no-drag]"
      onClick={() => openThread(ws, task.id, NO_ORIGIN)}
    >
      {t('Show in Threads')}
    </Button>
  )
}
