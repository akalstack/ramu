import type { ReactNode } from 'react'
import type { ReportTone } from '@ramu/shared/chat/threadReport'
import { TranscriptRow } from '../../../chat/TranscriptRow'
import { TOOL_CARD_CLASS, TOOL_SECTION_LABEL_CLASS } from '../styles'

/**
 * A request once settled (an approval, a form, a secret, a question): one quiet row saying how it ended and what it
 * was, which opens to everything it asked. `actions` stay on the row, such as Forget.
 */
export function ResolvedRequestRow({
  openKey,
  icon,
  state,
  title,
  titleText = title,
  note,
  actions,
  line,
  card = false,
  data,
  children,
}: {
  /** Remembers the row open for the conversation, as tool rows do. */
  openKey: string
  icon: ReactNode
  state: { text: string; tone: ReportTone }
  title: string
  titleText?: string
  note?: string
  actions?: ReactNode
  line?: { text: ReactNode; tone: ReportTone }
  /** It asked the person for something of theirs (an answer, a form, a secret), so it keeps a card's surface. */
  card?: boolean
  /** `data-*` attributes other parts of the view find the row by. */
  data?: Record<`data-${string}`, string>
  children: ReactNode
}) {
  return (
    <TranscriptRow
      label={`${state.text}: ${title}`}
      icon={icon}
      state={state}
      title={title}
      titleText={titleText}
      note={note}
      actions={actions}
      line={line}
      card={card}
      memoryKey={openKey}
      {...data}
    >
      <div className={`${TOOL_CARD_CLASS} w-full`}>{children}</div>
    </TranscriptRow>
  )
}

/** One labelled part of a resolved request's detail, ruled off from the part above it. */
export function ResolvedSection({
  label,
  children,
  first = false,
}: {
  label?: ReactNode
  children: ReactNode
  first?: boolean
}) {
  return (
    <div className={`space-y-1 p-[8px_12px_10px] ${first ? '' : 'border-t border-border'}`}>
      {label && <span className={`block ${TOOL_SECTION_LABEL_CLASS}`}>{label}</span>}
      {children}
    </div>
  )
}

export const RESOLVED_TEXT_CLASS = 'm-0 whitespace-pre-wrap [overflow-wrap:anywhere] text-caption text-muted-foreground'
