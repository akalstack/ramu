import { useEffect, useState, useSyncExternalStore } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { translate, type Ordinal } from '@ramu/shared/i18n'
import { elapsedText } from '@ramu/shared/chat/agentActivity'
import { holdsTurn } from '@ramu/shared/chat/helperPresentation'
import { SHOWN_THOUGHT, type ShownSteps } from '@ramu/shared/chat/shownSteps'
import { saysCall, statusLine } from '@ramu/shared/chat/turnHeadline'
import { workClock } from '@ramu/shared/chat/turnPauses'
import { useAppLanguage, useStoreValue } from '../runtime/store'
import { useMoveCommand } from '../runtime/useMoveCommand'
import { holdStatus } from '@ramu/shared/chat/threadStatus'
import { useDelayedStatus } from '../runtime/useDelayedStatus'
import type { RowVisibility } from '../runtime/rowVisibility'
import { QuietLink } from './QuietLink'
import type { Chat } from '../runtime/types'
import { font, radius, space, useTheme } from '../theme'
import { T, tap } from './ui'
import { TouchRow } from './TouchRow'
import { Disclosure, Shimmer } from './Motion'
import { WorkRowIcon } from './Transcript'
import { mobileThreadActivity } from '../runtime/threadActivity'
import { StatusGlyph } from './StatusGlyph'
import { FloatingPill } from './FloatingPill'

const never = () => () => {}

/** The row of the thought a turn is on, by the name it reports itself with: thoughts back to back share the first's. */
function newestThought(items: Chat['items'] = []): string | undefined {
  let first = items.length
  while (items[first - 1]?.kind === 'thinking') first--
  return first < items.length ? `${SHOWN_THOUGHT}:${items[first]!.id}` : undefined
}

/**
 * The turn's live status. As a pill in the composer's activity row it says what the agent is doing (the running
 * command or file) and for how long, and opens the turn's latest steps and Stop. `inline` is the desktop's status line
 * at the end of the running turn instead.
 */
/** The inline status line's one height, whatever it says or while it is quiet. */
export const WORKING_LINE_HEIGHT = 24

export function WorkingLine({
  chat,
  sending,
  starting,
  inline,
  clock,
  callShown,
  steps,
  shownSteps,
  onPress,
}: {
  chat: Chat
  sending?: boolean
  /** The host has the message but has not yet said its turn started: it reads as working, so the line never blanks. */
  starting?: boolean
  inline?: boolean
  /** Inline only: the row at the top of the running turn, since when it counts, and which rows are on screen. */
  clock?: { rows: RowVisibility; id: string | undefined; since?: number }
  /** Inline only: tool calls are hidden, so the line says the latest one. */
  callShown?: boolean
  /** Inline only: tool calls are hidden, so pressing the line opens the turn's steps so far. */
  steps?: { open: boolean; toggle(): void }
  /** Inline only: the steps that have a row on screen, which the line then leaves to them. */
  shownSteps?: ShownSteps
  onPress?(): void
}) {
  // The language and whether the host is reachable, not the whole store: a keystroke or another thread leaves it alone.
  const language = useAppLanguage()
  const { c } = useTheme()
  const t = (text: string) => translate(language, text)
  const say = (text: string, values?: Record<string, string | number | Ordinal>) => translate(language, text, values)
  const online = useStoreValue((store) => store.isOnline(chat.computerId))
  const running = chat.status === 'running' && online
  // The time the row at the top counts from, so the two never differ as one takes over from the other.
  const own = chat.turnStartedAt ? workClock(chat.turnStartedAt, chat.turnPaused) : null
  const since = clock?.since ?? own?.since ?? null
  // While the turn waits its time stands still, so nothing ticks.
  const worked = own?.worked
  const clockSeen = useSyncExternalStore(clock?.rows.subscribe ?? never, () => !!clock?.id && clock.rows.has(clock.id))
  // A row just added is reported on screen a moment later, so only one that stays away counts as out of view.
  // Keyed by that row: a turn just sent never starts as out of view because the one before it was.
  const clockAway = useDelayedStatus(clock?.id ?? chat.id, clock?.id && !clockSeen ? 'away' : null) !== null
  const clockShown = !!clock?.id && !clockAway
  const call =
    callShown && running && !chat.compacting && (chat.activityLabel ?? 'Working') === 'Working' ? chat.call : null
  const stepsOpen = !!steps?.open
  // A row above a message the person sent since is not at the end: what goes on is said under that message.
  const onRow = (id: string | undefined) => stepsOpen && !chat.messageLast && id !== undefined && !!shownSteps?.has(id)
  const callOnRow = useSyncExternalStore(shownSteps?.subscribe ?? never, () => onRow(call?.id))
  const thoughtOnRow = useSyncExternalStore(shownSteps?.subscribe ?? never, () => onRow(newestThought(chat.items)))
  const move = useMoveCommand(chat)
  // The lead finished its turn but sub-agents it started, or commands it said it is waiting on, are still at work: the
  // thread is waiting on them, not done. Other background commands such as a dev server are not waited on; their own
  // pill shows them.
  const ended = chat.items?.findLast((item) => item.kind !== 'note' && item.kind !== 'memory')?.kind === 'end'
  const waitingOn =
    online && !sending && (!running || ended) && chat.status !== 'needs-input' && chat.status !== 'failed'
      ? [...mobileThreadActivity(chat, online).helpers, ...(chat.awaited ?? [])]
          .filter(holdsTurn)
          .map((task) => ({ name: task.name, isCommand: task.taskType === 'local_bash' }))
      : []
  const working = running || (!!starting && online)
  // Waiting for room, for the turn or for its heavy commands, is said above the message box.
  const hold = running && chat.hold && chat.hold.kind !== 'room' && chat.hold.kind !== 'command' ? chat.hold : null
  // Inline, the line says the time only while the turn's top is out of view; otherwise a tick a second would draw the
  // same words again.
  const counts = !inline || (!clockShown && (running || waitingOn.length > 0))
  const [now, setNow] = useState(Date.now)
  const ticking = online && counts && !!since && worked === undefined
  useEffect(() => {
    if (!ticking) return
    // Reconnecting shows the real time at once, not the one it stopped at.
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [ticking, since])
  const time = since ? elapsedText(worked ?? now - since) : null
  if (inline) {
    const offline = !online && chat.status === 'running'
    const holdStatusNow = hold ? holdStatus(hold) : null
    const state = {
      offline,
      held: holdStatusNow ? say(holdStatusNow.full, holdStatusNow.values) : undefined,
      compacting: working && !!chat.compacting,
      sending: !working && !waitingOn.length,
      starting: working && chat.activityLabel === 'Starting…',
      call: call ? ('words' in call ? call.words : say(call.label, call.values)) : undefined,
      callShown: callOnRow,
      thoughtShown: thoughtOnRow,
      messageLast: chat.messageLast,
      waitingOn,
      thinking: running && !ended && !!chat.thinking,
      goal: chat.goal?.status === 'active',
      paused: own?.why,
      clockShown,
    }
    const line =
      offline || working || waitingOn.length || (sending && online)
        ? statusLine(say, state, counts && time ? time : undefined)
        : null
    // The desktop's ChatStatus: what the agent is doing, shimmering at the end of the turn. One height from sending to
    // the turn's end, whatever it says and while it says nothing, so the end of the chat never shifts under it.
    if (line === null) return <View style={{ height: WORKING_LINE_HEIGHT }} />
    // The mark and the button go with the call's words, so neither is ever here without them.
    const said = call && saysCall(state) ? call : null
    return (
      <View style={{ height: WORKING_LINE_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <Pressable
          disabled={!steps}
          accessibilityRole={steps ? 'button' : 'text'}
          accessibilityState={steps ? { expanded: steps.open } : undefined}
          accessibilityHint={steps ? t(steps.open ? 'Hide the steps' : 'Show the steps so far') : undefined}
          // A count read out every second would drown everything else.
          accessibilityLiveRegion={counts && since ? 'none' : 'polite'}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 4 }}
          onPress={() => {
            tap()
            steps?.toggle()
          }}
          style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.s }}
        >
          {said ? <WorkRowIcon icon={said.icon} color={c.text2} /> : null}
          <View style={{ flexShrink: 1 }}>
            <Shimmer size={font.control}>{line}</Shimmer>
          </View>
          {steps ? <Disclosure open={steps.open} color={c.text2} /> : null}
        </Pressable>
        {said?.movable && move ? (
          <QuietLink
            key={said.id}
            label={t('Run in background')}
            busyLabel={t('Moving to background…')}
            hint={t('Let the agent carry on while this keeps running')}
            onPress={() => move(said.id)}
          />
        ) : null}
      </View>
    )
  }
  // From the moment a message is sent, so the pill does not wait for the host to report the turn.
  if (!working && !(sending && online)) return null
  const step = chat.compacting
    ? { label: 'Compacting context…' }
    : running
      ? (chat.step ?? { label: 'Working' })
      : { label: 'Sending…' }
  return (
    <TouchRow
      height={28}
      outer={{ flexShrink: 0, maxWidth: 320 }}
      accessibilityLiveRegion="polite"
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={[t(step.label), step.detail, time].filter(Boolean).join(', ')}
      disabled={!onPress}
      onPress={() => {
        tap()
        onPress?.()
      }}
      style={(pressed) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        height: 28,
        paddingHorizontal: space.s + 2,
        borderRadius: radius.full,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: c.line2,
        backgroundColor: pressed ? c.pressed : 'transparent',
        flexShrink: 0,
        maxWidth: 320,
      })}
    >
      <StatusGlyph status="running" size={12} label={null} />
      <T size={font.caption} weight="500">
        {t(step.label)}
      </T>
      {step.detail ? (
        <T size={font.caption} mono numberOfLines={1} style={{ flexShrink: 1 }}>
          {step.detail}
        </T>
      ) : null}
      {running && time ? (
        <T size={font.caption} tone="text2" style={{ fontVariant: ['tabular-nums'] }}>
          {time}
        </T>
      ) : null}
    </TouchRow>
  )
}

/**
 * A quiet pill saying the host is catching up the thread this phone holds, or that its connection is being reopened.
 * It floats in the row above the message box beside Next, so it takes no room in the transcript and the messages
 * already shown are refreshed in place. Nothing is wrong and nothing needs the person, so it neither shimmers, spins
 * nor takes the accent. One pill whose words change in place.
 */
export function SyncLine({ reconnecting, label: given }: { reconnecting?: string; label?: string }) {
  const language = useAppLanguage()
  const label =
    given ??
    (reconnecting === undefined
      ? translate(language, 'Catching up on messages…')
      : translate(language, 'Reconnecting to {host}…', { host: reconnecting }))
  return (
    <View
      pointerEvents="none"
      accessible
      accessibilityRole="text"
      accessibilityLabel={label}
      accessibilityLiveRegion="polite"
      style={{ flexShrink: 1 }}
    >
      <FloatingPill>
        <T size={font.control} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
          {label}
        </T>
      </FloatingPill>
    </View>
  )
}
