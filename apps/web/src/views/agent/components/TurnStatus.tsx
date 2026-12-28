import { useSyncExternalStore, type ReactNode } from 'react'
import { statusLine, type StatusLineState } from '@ramu/shared/chat/turnHeadline'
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
  icon,
  action,
  enter,
  stepsKey,
}: {
  state: StatusLineState
  clock: TurnClock
  since: number | null
  icon?: ReactNode
  action?: ReactNode
  enter?: boolean
  /** The turn's line that holds its hidden steps (`hiddenTurnKey`), which pressing this one opens too. */
  stepsKey?: string
}) {
  const [open, setOpen] = useRememberedOpen(stepsKey)
  const clockShown = useSyncExternalStore(clock.subscribe, clock.shown, clock.shown)
  const line = (elapsed?: string) => statusLine(translate, { ...state, clockShown }, elapsed)
  const label = line()
  if (label === null) return <div className={WORKING_CLASS} aria-hidden />
  // Words that never carry a time are not drawn again each second.
  const counts = !clockShown && !state.offline && state.held === undefined && !state.sending && !state.starting
  return (
    <ChatStatus
      label={label}
      since={counts ? since : null}
      timed={(elapsed) => line(elapsed)!}
      compacting={state.compacting}
      icon={icon}
      action={action}
      enter={enter}
      steps={stepsKey === undefined ? undefined : { open, toggle: () => setOpen(!open) }}
    />
  )
}
