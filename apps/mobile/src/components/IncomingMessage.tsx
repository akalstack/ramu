import type { ReactNode } from 'react'
import { messagePreview } from '@ramu/shared/chat/eventMarks'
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
  lead,
  name,
  meta,
  aside,
  at,
  text,
  status,
  onOpen,
}: {
  /** The sender line as plain words, for a screen reader. */
  label: string
  icon: ReactNode
  /** What it is, before who sent it. */
  lead: string
  /** Who sent it. */
  name: string
  meta?: string
  /** The sending thread's project. */
  aside?: ReactNode
  at?: number
  /** The words the agent received. */
  text: string
  /** Where the message stands while it waits, with its actions. */
  status?: ReactNode
  /** Opens the thread that sent it. */
  onOpen?: () => void
}) {
  const say = useSay()
  const { more } = rowPreview(text)
  const { first } = rowPreview(messagePreview(text, name))
  return (
    <TranscriptRow
      label={label}
      icon={icon}
      lead={lead}
      title={name}
      titleLines={2}
      note={meta}
      aside={aside}
      at={at}
      ongoing
      line={first ? { text: questionPreview(first), tone: 'muted', preview: true } : undefined}
      status={status}
      memoryKey={at === undefined ? undefined : `message:${label}:${at}`}
      actions={onOpen ? <RowAction label={say('Open')} hint={say('Open thread')} onPress={onOpen} /> : null}
    >
      {more ? <Markdown text={text.trim()} density="compact" /> : null}
    </TranscriptRow>
  )
}
