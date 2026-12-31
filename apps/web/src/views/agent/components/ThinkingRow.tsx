import { t as translate, useLanguage } from '../../../i18n'
import { Collapsible, CollapsibleTrigger } from '@/components/ui/collapsible'
import { FoldPanel } from '../../../chat/FoldPanel'
import { Button } from '@/components/desktop-button'
import { ChevronRight } from '@/icons'
import { thoughtBlock, thoughtWorkRow } from '@ramu/shared/chat/thoughtLine'
import { ActivityText } from '../../../chat/ActivityText'
import { useChatFade } from '../../../chat/ChatMotion'
import { useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import type { AgentEvent } from '@ramu/shared/types'
import { EventSequences, thinkingKey, useRememberedOpen } from '../lib/openRows'
import { SHOWN_THOUGHT } from '@ramu/shared/chat/shownSteps'
import { ShownRows } from '../lib/shownSteps'
import { MarkdownText } from '../../../chat/MarkdownText'
import { endFollow } from '../../../chat/endFollow'
import { scrollMotion } from '../../../workspace/panelMotion'
import { useScrollFade } from '../hooks/useScrollFade'
import { WorkRowIcon } from './ToolIcon'
import {
  CARET_CLASS,
  DISCLOSURE_ROW_CLASS,
  TOOL_DISCLOSURE_PANEL_CLASS,
  TOOL_ICON_CLASS,
  TOOL_SUMMARY_CLASS,
} from '../styles'

/**
 * Reasoning the provider shared, as one quiet line in the tool rows' style: "Thought · <its first sentence>", cut at
 * the end of the row. While it streams the line reads "Thinking · <the newest paragraph the agent has finished>" and
 * shimmers as a running call's does. Opened, the line is only its label and the whole thought follows as markdown,
 * each new block fading in while it streams.
 */
export function ThinkingRow({ text, event, active = false }: { text: string; event?: AgentEvent; active?: boolean }) {
  useLanguage()
  // Named by its event, so it stays as the person left it when its turn folds or its row is drawn again.
  const sequences = useContext(EventSequences)
  const [open, setOpen] = useRememberedOpen(event && thinkingKey(event, sequences))
  const body = useScrollFade<HTMLDivElement>()
  const rows = useContext(ShownRows)
  useLayoutEffect(() => (active ? rows.show(SHOWN_THOUGHT) : undefined), [rows, active])
  const row = useMemo(() => thoughtWorkRow(text, active, translate), [text, active])
  // The closed line moves on a paragraph at a time while it streams, each one fading in as a reply's blocks do.
  const lineFade = useChatFade<HTMLSpanElement>(active ? String(thoughtBlock(text)) : '')
  // Follow the newest line while thinking streams, until the reader scrolls up in it.
  const [follow] = useState(() => endFollow())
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
  }, [open, body, follow])
  useLayoutEffect(() => {
    const el = body.current
    if (active && el && follow.following) el.scrollTo({ top: el.scrollHeight, behavior: scrollMotion() })
  }, [text, active, body, follow])
  return (
    <Collapsible open={open} onOpenChange={setOpen} className={`thinking ${DISCLOSURE_ROW_CLASS}`}>
      <CollapsibleTrigger render={<Button variant="ghost" className="w-full min-w-0" />}>
        <WorkRowIcon icon={row.icon} className={TOOL_ICON_CLASS} />
        <span ref={lineFade} className="flex min-w-0">
          {/* Opened, the thought itself is below, so the line keeps only its label. */}
          <ActivityText active={row.shimmer} className={TOOL_SUMMARY_CLASS}>
            {open ? translate(active ? 'Thinking' : 'Thought') : row.title}
          </ActivityText>
        </span>
        <ChevronRight size={12} className={CARET_CLASS} aria-hidden="true" />
      </CollapsibleTrigger>
      <FoldPanel className={TOOL_DISCLOSURE_PANEL_CLASS} holds={text}>
        <MarkdownText ref={body} density="compact" className={THOUGHT_BODY_CLASS} streaming={active}>
          {text}
        </MarkdownText>
      </FoldPanel>
    </Collapsible>
  )
}

/** An opened thought's text: quiet markdown that scrolls past a few lines. */
export const THOUGHT_BODY_CLASS =
  'thinking-body fade-scroll [--fade-top:0px] [--fade-bottom:0px] [mask-image:linear-gradient(to_bottom,_transparent_0,_#000_var(--fade-top),_#000_calc(100%_-_var(--fade-bottom)),_transparent_100%)] [transition:--fade-top_0.14s_ease-out,_--fade-bottom_0.14s_ease-out] m-[2px_0_4px] text-muted-foreground [overflow-wrap:anywhere] overflow-y-auto [&_:is(strong,h1,h2,h3,h4,h5,h6)]:text-muted-foreground [&_:not(pre)>code]:text-inherit max-h-[260px]'
