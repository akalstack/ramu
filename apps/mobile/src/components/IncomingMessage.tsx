import type { ReactNode } from 'react'
import { questionPreview } from '@ramu/shared/chat/questions'
import { useSay } from '../i18n'
import { Markdown } from './Markdown'
import { RowAction, rowPreview, TranscriptRow } from './TranscriptRow'

/**
 * User input the person did not type (another thread, a chat app, a routine), as on the desktop: a row with its mark
 * and name and the first line of what it says, which opens to the whole message. The person's own messages keep their
 * bubble, so who said what reads at a glance.
 */
export function IncomingMessage({
  label,
  icon,
  meta,
  at,
  text,
  onOpen,
}: {
  label: string
  icon: ReactNode
  meta?: string
  at?: number
  /** The words the agent received. */
  text: string
  /** Opens the thread that sent it. */
  onOpen?: () => void
}) {
  const say = useSay()
  const { first, more } = rowPreview(text)
  return (
    <TranscriptRow
      label={label}
      icon={icon}
      title={label}
      note={meta}
      at={at}
      ongoing
      line={first ? { text: questionPreview(first), tone: 'muted', preview: true } : undefined}
      memoryKey={at === undefined ? undefined : `message:${label}:${at}`}
      actions={onOpen ? <RowAction label={say('Open')} hint={say('Open thread')} onPress={onOpen} /> : null}
    >
      {more ? <Markdown text={text.trim()} density="compact" /> : null}
    </TranscriptRow>
  )
}
