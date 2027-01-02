import { useContext, useSyncExternalStore, type ReactNode } from 'react'
import { saysCall, statusLine, type StatusLineState } from '@ramu/shared/chat/turnHeadline'
import { elapsedText } from '@ramu/shared/chat/agentActivity'
import { ChatStatus } from '../../../chat/ChatMotion'
import { t as translate } from '../../../i18n'
import { useRememberedOpen } from '../lib/openRows'
import { SHOWN_THOUGHT } from '@ramu/shared/chat/shownSteps'
import { ShownRows } from '../lib/shownSteps'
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
  callId,
  onBackground,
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
  /** The latest call, where tool calls are hidden. */
  callId?: string
  /** Sends that call to the background, while it can go there. */
  onBackground?: (id: string) => void | Promise<void>
  enter?: boolean
  /** The turn's line that holds its hidden steps (`hiddenTurnNames`), which pressing this one opens too. */
  stepsKey?: string
}) {
  const [open, setOpen] = useRememberedOpen(stepsKey)
  const clockShown = useSyncExternalStore(clock.subscribe, clock.shown, clock.shown)
  const rows = useContext(ShownRows)
  // A row above a message the person sent since is not at the end: what goes on is said under that message.
  const onRow = (id: string | undefined) => open && !state.messageLast && id !== undefined && rows.has(id)
  const callShown = useSyncExternalStore(
    rows.subscribe,
    () => onRow(callId),
    () => false,
  )
  const thoughtShown = useSyncExternalStore(
    rows.subscribe,
    () => onRow(SHOWN_THOUGHT),
    () => false,
  )
  const shown = { ...state, callShown, thoughtShown, clockShown }
  // The mark and the button go with the call's words, so neither is ever here without them.
  const says = saysCall(shown)
  const action =
    says && callId !== undefined && onBackground ? (
      <BackgroundButton key={callId} onBackground={() => onBackground(callId)} />
    ) : undefined
  const line = (elapsed?: string) => statusLine(translate, shown, elapsed)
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
      icon={says ? icon : undefined}
      action={action}
      enter={enter}
      steps={stepsKey === undefined ? undefined : { open, toggle: () => setOpen(!open) }}
    />
  )
}
