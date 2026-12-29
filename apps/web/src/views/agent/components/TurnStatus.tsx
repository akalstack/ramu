import { useContext, useSyncExternalStore, type ReactNode } from 'react'
import { statusLine, type StatusLineState } from '@ramu/shared/chat/turnHeadline'
import { elapsedText } from '@ramu/shared/chat/agentActivity'
import { ChatStatus } from '../../../chat/ChatMotion'
import { t as translate } from '../../../i18n'
import { useRememberedOpen } from '../lib/openRows'
import { RowButtons } from '../lib/shownButtons'
import type { TurnClock } from '../lib/turnClock'
import { WORKING_CLASS } from '../styles'
import { BackgroundButton } from './BackgroundButton'

/** The line at the end of a thread at work, which counts the turn's time while the line at its top is out of view. */
export function TurnStatus({
  state,
  clock,
  since,
  worked,
  icon,
  movable,
  enter,
  stepsKey,
}: {
  state: StatusLineState
  clock: TurnClock
  since: number | null
  /** The time it stands at while the turn waits, instead of counting. */
  worked?: number
  /** The latest call's own mark, beside its words. */
  icon?: ReactNode
  /** The running command that can go to the background, where tool calls are hidden. */
  movable?: { id: string; move: (id: string) => void | Promise<void> }
  enter?: boolean
  /** The turn's line that holds its hidden steps (`hiddenTurnKey`), which pressing this one opens too. */
  stepsKey?: string
}) {
  const [open, setOpen] = useRememberedOpen(stepsKey)
  const clockShown = useSyncExternalStore(clock.subscribe, clock.shown, clock.shown)
  const rows = useContext(RowButtons)
  // An open row of the command carries the button itself; in a group still closed, or with the steps closed, none does.
  const onRow = useSyncExternalStore(
    rows.subscribe,
    () => open && !!movable && rows.has(movable.id),
    () => false,
  )
  const action =
    movable && !onRow ? <BackgroundButton key={movable.id} onBackground={() => movable.move(movable.id)} /> : undefined
  const line = (elapsed?: string) => statusLine(translate, { ...state, stepsOpen: open, clockShown }, elapsed)
  // Words that never carry a time are not drawn again each second.
  const counts = !clockShown && !state.offline && state.held === undefined && !state.sending && !state.starting
  const label = line(counts && worked !== undefined ? elapsedText(worked) : undefined)
  if (label === null)
    return action ? <div className={WORKING_CLASS}>{action}</div> : <div className={WORKING_CLASS} aria-hidden />
  return (
    <ChatStatus
      label={label}
      since={counts && worked === undefined ? since : null}
      timed={(elapsed) => line(elapsed)!}
      compacting={state.compacting}
      icon={open ? undefined : icon}
      action={action}
      enter={enter}
      steps={stepsKey === undefined ? undefined : { open, toggle: () => setOpen(!open) }}
    />
  )
}
