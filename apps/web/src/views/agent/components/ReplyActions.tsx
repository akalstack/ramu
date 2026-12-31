import { useMemo } from 'react'
import { stripMemoryMarks } from '@ramu/shared/chat/memoryUse'
import type { AgentEvent } from '@ramu/shared/types'
import { CopyButton } from './CopyButton'
import { MessageActions } from './MessageActions'
import { MessageMore } from './MessageMore'
import { MessageTime } from './MessageTime'

/**
 * What can be done with a reply, and when it came. Copy is drawn on the reading column's edge and ⋯ where the words of
 * the rows above it begin, so the buttons' own room reaches past the edge instead.
 */
export function ReplyActions({
  event: e,
  forkSeq,
  inChat,
  className = '',
  ...props
}: Omit<React.ComponentProps<typeof MessageActions>, 'children'> & {
  event: Extract<AgentEvent, { kind: 'text' }>
  forkSeq?: number
  inChat?: boolean
}) {
  const text = useMemo(() => stripMemoryMarks(e.text), [e.text])
  return (
    <MessageActions className={`-ml-[3px] gap-0 ${className}`} {...props}>
      {/* The time comes last, so its changing width never moves the buttons. */}
      <CopyButton text={text} markdown />
      <MessageMore text={text} chat={inChat} seq={forkSeq} />
      <MessageTime at={e.at} />
    </MessageActions>
  )
}
