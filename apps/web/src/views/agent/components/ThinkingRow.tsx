import { t as translate, useLanguage } from '../../../i18n'
import { Collapsible, CollapsibleTrigger } from '@/components/ui/collapsible'
import { FoldPanel } from '../../../chat/FoldPanel'
import { Button } from '@/components/desktop-button'
import { ChevronDown, Lightbulb } from '@/icons'
import { NEW_THOUGHT, thoughtBlock, thoughtLine, thoughtTitle, tickThought } from '@ramu/shared/chat/thoughtLine'
import { useChatFade } from '../../../chat/ChatMotion'
import { useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import type { AgentEvent } from '@ramu/shared/types'
import { EventSequences, thinkingKey, useRememberedOpen } from '../lib/openRows'
import { MarkdownText } from '../../../chat/MarkdownText'
import { endFollow } from '../../../chat/endFollow'
import { scrollMotion } from '../../../workspace/panelMotion'
import { useScrollFade } from '../hooks/useScrollFade'
import { formatDuration } from '../lib/format'
import { WorkingText } from './WorkingText'
import { DISCLOSURE_ROW_CLASS, TOOL_DISCLOSURE_CLASS, TOOL_DISCLOSURE_PANEL_CLASS, TOOL_ICON_CLASS } from '../styles'

/**
 * Reasoning the provider shared, as a titled row ("Working it out" while it streams, then "Reasoning" or "Reasoned for
 * 4s") with the thought quoted beneath it while closed: the newest finished paragraph, shimmering, as it streams; its
 * opening, two lines at most, once it ends. Opened, the quote gives way to the whole thought as markdown, each new
 * block fading in while it streams.
 */
export function ThinkingRow({ text, event, active = false }: { text: string; event?: AgentEvent; active?: boolean }) {
  useLanguage()
  // Named by its event, so it stays as the person left it when its turn folds or its row is drawn again.
  const sequences = useContext(EventSequences)
  const [open, setOpen] = useRememberedOpen(event && thinkingKey(event, sequences))
  const [timing, setTiming] = useState(() => tickThought(NEW_THOUGHT, active, Date.now()))
  const body = useScrollFade<HTMLDivElement>()
  const line = useMemo(() => thoughtLine(text, active), [text, active])
  // The closed line moves on a paragraph at a time while it streams, each one fading in as a reply's blocks do.
  const lineFade = useChatFade<HTMLParagraphElement>(active ? String(thoughtBlock(text)) : '')
  useEffect(() => setTiming((current) => tickThought(current, active, Date.now())), [active])
  const heading = thoughtTitle(active, timing.took)
  const title =
    heading.label === 'Reasoned for {0}'
      ? translate(heading.label, { '0': formatDuration(heading.took) })
      : translate(heading.label)
  // Follow the newest line while thinking streams, until the reader scrolls up in it.
  const [follow] = useState(endFollow)
  useEffect(() => {
    const el = body.current
    if (!el) return
    const scrolled = () => follow.scrolled(el)
    const wheeled = (event: WheelEvent) => follow.wheel(el, event.deltaY)
    el.addEventListener('scroll', scrolled, { passive: true })
    el.addEventListener('wheel', wheeled, { passive: true })
    return () => {
      el.removeEventListener('scroll', scrolled)
      el.removeEventListener('wheel', wheeled)
    }
  })
  useLayoutEffect(() => {
    const el = body.current
    if (active && el && follow.following) el.scrollTo({ top: el.scrollHeight, behavior: scrollMotion() })
  }, [text, active, body, follow])
  return (
    <Collapsible open={open} onOpenChange={setOpen} className={`thinking ${DISCLOSURE_ROW_CLASS}`}>
      <CollapsibleTrigger render={<Button variant="ghost" className="w-full min-w-0" />}>
        <Lightbulb size={14} className={TOOL_ICON_CLASS} />
        {/* Not a tool-summary: a tool group shrinks those, and the title must always read in full. */}
        <span className="flex-none whitespace-nowrap font-sans text-chat text-inherit">{title}</span>
        <ChevronDown size={12} className={TOOL_DISCLOSURE_CLASS} aria-hidden="true" />
      </CollapsibleTrigger>
      {/* Quoted under the title rather than beside it, so the title never hides and a finished thought gets two lines. */}
      {!open && line && (
        <p
          ref={lineFade}
          className="thinking-line m-[0_0_4px_7px] min-w-0 border-l-2 border-border pl-3 font-sans text-chat text-muted-foreground [overflow-wrap:anywhere] line-clamp-2"
        >
          {active ? <WorkingText>{line}</WorkingText> : line}
        </p>
      )}
      <FoldPanel className={TOOL_DISCLOSURE_PANEL_CLASS} holds={text}>
        <MarkdownText
          ref={body}
          density="compact"
          className="thinking-body fade-scroll [--fade-top:0px] [--fade-bottom:0px] [mask-image:linear-gradient(to_bottom,_transparent_0,_#000_var(--fade-top),_#000_calc(100%_-_var(--fade-bottom)),_transparent_100%)] [transition:--fade-top_0.14s_ease-out,_--fade-bottom_0.14s_ease-out] m-[2px_0_4px] text-muted-foreground [overflow-wrap:anywhere] overflow-y-auto [&_:is(strong,h1,h2,h3,h4,h5,h6)]:text-muted-foreground [&_:not(pre)>code]:text-inherit max-h-[260px]"
          streaming={active}
        >
          {text}
        </MarkdownText>
      </FoldPanel>
    </Collapsible>
  )
}
