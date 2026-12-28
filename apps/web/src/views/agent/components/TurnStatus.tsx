import { useSyncExternalStore, type ReactNode } from 'react'
import { statusLine, type StatusLineState } from '@ramu/shared/chat/turnHeadline'
import { elapsedText } from '@ramu/shared/chat/agentActivity'
import { ChatStatus } from '../../../chat/ChatMotion'
import { t as translate } from '../../../i18n'
import { useRememberedOpen } from '../lib/openRows'
import type { TurnClock } from '../lib/turnClock'
import { WORKING_CLASS } from '../styles'

/** The line at the end of a thread at work, which counts the turn's time while the line at its top is out of view. */
export function TurnStatus({
  state,
  clock,
  since,
  worked,
  icon,
  action,
  enter,
  stepsKey,
}: {
  state: StatusLineState
  clock: TurnClock
  since: number | null
  /** The time it stands at while the turn waits, instead of counting. */
  worked?: number
  icon?: ReactNode
  action?: ReactNode
  enter?: boolean
  /** The turn's line that holds its hidden steps (`hiddenTurnKey`), which pressing this one opens too. */
  stepsKey?: string
}) {
  const [open, setOpen] = useRememberedOpen(stepsKey)
  const clockShown = useSyncExternalStore(clock.subscribe, clock.shown, clock.shown)
  const line = (elapsed?: string) => statusLine(translate, { ...state, clockShown }, elapsed)
  // Words that never carry a time are not drawn again each second.
  const counts = !clockShown && !state.offline && state.held === undefined && !state.sending && !state.starting
  const label = line(counts && worked !== undefined ? elapsedText(worked) : undefined)
  if (label === null) return <div className={WORKING_CLASS} aria-hidden />
  return (
    <ChatStatus
      label={label}
      since={counts && worked === undefined ? since : null}
      timed={(elapsed) => line(elapsed)!}
      compacting={state.compacting}
      icon={icon}
      action={action}
      enter={enter}
      steps={stepsKey === undefined ? undefined : { open, toggle: () => setOpen(!open) }}
    />
  )
}
