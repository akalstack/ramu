import { useContext, useMemo } from 'react'
import { noteRow } from '@ramu/shared/chat/turnNotes'
import type { AgentEvent } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Collapsible, CollapsibleTrigger } from '@/components/ui/collapsible'
import { ChevronRight, MessageSquare } from '@/icons'
import { FoldPanel } from '../../../chat/FoldPanel'
import { MarkdownText } from '../../../chat/MarkdownText'
import { t, useLanguage } from '../../../i18n'
import { EventSequences, noteKey, useRememberedOpen } from '../lib/openRows'
import { CARET_CLASS, DISCLOSURE_ROW_CLASS, TOOL_DISCLOSURE_PANEL_CLASS, TOOL_ICON_CLASS } from '../styles'

const NOTE_TEXT_CLASS =
  'note-body min-w-0 flex-1 text-muted-foreground select-text [overflow-wrap:anywhere] [&_:is(strong,h1,h2,h3,h4,h5,h6)]:text-muted-foreground'

/**
 * What the agent said before it went on working, as a quiet row among its calls: whole when it is short, else its
 * first lines, which open to all of it. `data-event-seq` is where a link to the message finds it.
 */
export function NoteRow({ event }: { event: Extract<AgentEvent, { kind: 'text' }> }) {
  useLanguage()
  const sequences = useContext(EventSequences)
  const [open, setOpen] = useRememberedOpen(noteKey(event, sequences))
  const { text, opening } = useMemo(() => noteRow(event.text), [event.text])
  if (!text) return null
  const seq = sequences?.get(event)
  if (opening === null)
    return (
      <div className="note-row flex min-w-0 items-start gap-2 py-[3px] text-chat" data-event-seq={seq}>
        <MessageSquare size={14} className={`${TOOL_ICON_CLASS} mt-[0.25em]`} aria-hidden="true" />
        <MarkdownText density="compact" className={NOTE_TEXT_CLASS}>
          {text}
        </MarkdownText>
      </div>
    )
  return (
    <Collapsible open={open} onOpenChange={setOpen} className={`note-row ${DISCLOSURE_ROW_CLASS}`} data-event-seq={seq}>
      <CollapsibleTrigger
        render={<Button variant="ghost" className="h-auto w-full min-w-0 items-start whitespace-normal" />}
      >
        <MessageSquare size={14} className={`${TOOL_ICON_CLASS} mt-[0.25em]`} aria-hidden="true" />
        {/* Opened, the whole note is below, so the line keeps only its name. */}
        <span className={open ? 'min-w-0 text-left' : 'line-clamp-2 min-w-0 text-left [overflow-wrap:anywhere]'}>
          {open ? t('Note') : opening}
        </span>
        <ChevronRight size={12} className={`${CARET_CLASS} mt-[0.3em]`} aria-hidden="true" />
      </CollapsibleTrigger>
      <FoldPanel className={TOOL_DISCLOSURE_PANEL_CLASS} holds={text}>
        <MarkdownText density="compact" className={`${NOTE_TEXT_CLASS} pt-0.5 pb-1 pl-6`}>
          {text}
        </MarkdownText>
      </FoldPanel>
    </Collapsible>
  )
}
