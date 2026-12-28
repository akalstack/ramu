import type { ReactNode } from 'react'
import { threadNote } from '@ramu/shared/chat/threadCard'
import { threadNoteOf } from '@ramu/shared/chat/threadNotes'
import type { AgentEvent } from '@ramu/shared/types'
import { ListChecks } from '@/icons'
import { TranscriptRowGroup } from '../../../chat/TranscriptRow'
import { t, useLanguage } from '../../../i18n'
import { useWorkspace } from '../../../workspace/workspace'

/** Small lines that came back to back, as one that counts them and opens to each. It says when one can be undone. */
export function UpdatesRow({
  events,
  memoryKey,
  children,
}: {
  events: readonly AgentEvent[]
  memoryKey: string
  children: ReactNode
}) {
  useLanguage()
  const ws = useWorkspace()
  const undo = events.some((event) => {
    const note = threadNoteOf(event)
    return !!note && threadNote(note, ws.task(note.taskId)).undoable
  })
  const title = t('{0} updates', { 0: events.length })
  return (
    <TranscriptRowGroup
      label={title}
      icon={<ListChecks />}
      note={undo ? t('With Undo') : undefined}
      folds={{ memoryKey, holds: null, events }}
      data-updates=""
    >
      {children}
    </TranscriptRowGroup>
  )
}
