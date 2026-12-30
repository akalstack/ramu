import type { ReactNode } from 'react'
import type { Inside } from '@ramu/shared/chat/openFolds'
import { earlierStepsLabel } from '@ramu/shared/chat/turnNotes'
import { Collapsible, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Button } from '@/components/desktop-button'
import { ChevronRight } from '@/icons'
import { t, useLanguage } from '../../../i18n'
import { FoldPanel } from '../../../chat/FoldPanel'
import { useFold } from '../lib/openRows'
import { CARET_CLASS, TOOL_DISCLOSURE_PANEL_CLASS } from '../styles'
import { Drawn } from './TurnSummary'
import { TOOL_GROUP_CARET_SIZE, TOOL_GROUP_CLASS, TOOL_GROUP_LABEL_CLASS, TOOL_GROUP_TRIGGER_CLASS } from './ToolGroup'

/** "8 earlier steps": the older notes and calls of a turn still at work, one line like the call rows under it. */
export function EarlierSteps({
  steps,
  memoryKey,
  inside,
  events,
  children,
}: {
  steps: number
  memoryKey: string
  /** The disclosures of its steps: one the person opened keeps them in view when it folds. */
  inside: readonly Inside[]
  /** The steps themselves, so Find opens the line for a match in one. */
  events: unknown
  /** Makes the steps' rows, once the line opens: a turn that worked for hours has thousands, and draws often. */
  children: () => ReactNode
}) {
  useLanguage()
  const [open, setOpen] = useFold([memoryKey], inside)
  return (
    <Collapsible open={open} onOpenChange={setOpen} className={TOOL_GROUP_CLASS} data-step="" data-earlier-steps="">
      <CollapsibleTrigger render={<Button variant="ghost" className={TOOL_GROUP_TRIGGER_CLASS} />}>
        <span className={TOOL_GROUP_LABEL_CLASS}>{earlierStepsLabel(steps, t)}</span>
        <ChevronRight size={TOOL_GROUP_CARET_SIZE} className={CARET_CLASS} aria-hidden="true" />
      </CollapsibleTrigger>
      <FoldPanel className={TOOL_DISCLOSURE_PANEL_CLASS} events={events}>
        <div className="turn-steps flex flex-col gap-2 pt-1">
          <Drawn draw={children} />
        </div>
      </FoldPanel>
    </Collapsible>
  )
}
