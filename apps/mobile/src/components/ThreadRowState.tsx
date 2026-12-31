import { threadTime } from '@ramu/shared/doneThreads'
import { rowEmphasis, rowStateWords, showsStateWord, threadRowState } from '@ramu/shared/chat/threadRowFact'
import { threadLifecycle } from '@ramu/shared/chat/threadLifecycle'
import { threadStatus, turnWait, WORKING_STATUS } from '@ramu/shared/chat/threadStatus'
import { waitDelay } from '@ramu/shared/chat/delayedStatus'
import { waitedThreadsLine } from '@ramu/shared/chat/waitedThreads'
import { pausedHeadline, workingHeadline } from '@ramu/shared/chat/turnHeadline'
import { workClock, workedFor } from '@ramu/shared/chat/turnPauses'
import type { TurnPaused } from '@ramu/shared/types'
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { ago, useSay, useT, type Strings } from '../i18n'
import { Check, CircleHelp, Clock, GitPullRequest } from '../icons'
import { momentText } from '../runtime/momentText'
import { rowGoal } from '../runtime/rowGoal'
import { useDelayedStatus } from '../runtime/useDelayedStatus'
import type { Chat } from '../runtime/types'
import { font, useTheme } from '../theme'
import { StatusGlyph } from './StatusGlyph'
import { T } from './ui'

/** A row's colour by how it reads (`rowEmphasis`), the same on its mark, its time and its word. */
const EMPHASIS_TONE = { ongoing: 'accent', held: 'text2', 'needs-you': 'need', failed: 'bad', quiet: 'text2' } as const

/** Each status's word on the detail line, and the full phrase VoiceOver reads. */
const SHORT = {
  working: ['threadWorking', 'threadWorkingFull'],
  goal: ['threadGoal', 'threadGoalFull'],
  'turn-limit': ['threadTurnLimit', 'threadTurnLimitFull'],
  approval: ['threadApproval', 'threadApprovalFull'],
  input: ['threadInput', 'threadInputFull'],
  failed: ['threadFailed', 'threadFailedFull'],
  stopped: ['threadStopped', 'threadStoppedFull'],
  finished: ['threadFinished', 'threadFinishedFull'],
} as const satisfies Record<string, readonly [keyof Strings, keyof Strings]>

/** Where a thread stands, as every row on the phone says it: its mark, its colour, its word and the phrase read aloud. */
export function useThreadRowState(chat: Chat, { unread, done }: { unread: boolean; done: boolean }) {
  const say = useSay()
  const strings = useT()
  // A turn just sent reads as work until its wait for room has lasted, as on the desktop.
  const wait = chat.pending || done ? null : turnWait(chat, rowGoal(chat))
  const waitShows = useDelayedStatus(chat.id, wait && 'waiting', wait ? waitDelay(wait.since, Date.now()) : undefined)
  // Done says all there is to say of it, as its check mark does.
  const status =
    chat.pending || done
      ? null
      : wait && !waitShows
        ? WORKING_STATUS
        : threadStatus(chat, unread && (chat.status === 'idle' || chat.status === 'ready-for-review'), rowGoal(chat))
  // While its agent waits on threads still at work it names them or counts them, in the colour of what they ask.
  const waits = status ? waitedThreadsLine(threadLifecycle(chat, rowGoal(chat)).waiting, chat.waitingOn) : null
  const now = useMinute(status && (status.since ?? status.until))
  // A wait names what it waits for and until when or for how long, so it is worded from its values.
  const [shortText, fullText] = !status
    ? []
    : waits
      ? [say(waits.text, waits.values), say(waits.text, waits.values)]
      : status.kind === 'waiting' ||
          status.kind === 'limit' ||
          status.kind === 'checks' ||
          status.kind === 'paused' ||
          status.kind === 'blocked'
        ? [
            rowStateWords(status, say, momentText, now),
            status.kind === 'limit' ? rowStateWords(status, say, momentText, now) : say(status.full, status.values),
          ]
        : [strings[SHORT[status.kind][0]], strings[SHORT[status.kind][1]]]
  const working = status?.kind === 'working' || status?.kind === 'goal'
  const emphasis = chat.pending ? 'quiet' : rowEmphasis(status, waits)
  return {
    status,
    waits,
    /** Its word, for a status that has one to show. */
    word: showsStateWord(status) ? shortText! : null,
    fullText,
    working,
    emphasis,
    // A blocked goal asks nothing, so it is not emphasised, but its word is amber as in the thread.
    tone: status?.kind === 'blocked' ? 'need' : EMPHASIS_TONE[emphasis],
    // What the row's state icon says, as on the desktop; unread is the title's weight, never this icon.
    mark: chat.pending ? null : threadRowState({ status, waits, pullRequest: chat.pullRequest, done }),
  }
}

/** The time now, moving by the minute while a row says how long it has waited or until when. */
function useMinute(moment: number | null | undefined): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!moment) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [moment])
  return now
}

type ThreadRowState = ReturnType<typeof useThreadRowState>

/** The row's state icon; `hidePull` leaves out a pull request's, which the row says elsewhere. */
export function ThreadRowMark({
  chat,
  state: { mark, status, fullText },
  hidePull = false,
  starting = false,
  stuck = false,
}: {
  chat: Chat
  state: ThreadRowState
  hidePull?: boolean
  /** A new thread on its way to a host that is there: it starts, it does not wait. */
  starting?: boolean
  /** A new thread that will not start until the person looks at it. */
  stuck?: boolean
}) {
  const say = useSay()
  const { c } = useTheme()
  if (chat.pending)
    return starting ? (
      <StatusGlyph status="running" label={say('Starting…')} />
    ) : (
      <Clock size={13} color={stuck ? c.need : c.text2} />
    )
  const pull = mark === 'checks-failed' || mark === 'checks-running'
  if (!mark || (hidePull && pull)) return null
  if (mark === 'running' || mark === 'failed')
    return <StatusGlyph status={mark} goal={status?.kind === 'goal'} label={fullText ?? say('Agent working')} />
  const GlyphIcon = mark === 'needs-you' ? CircleHelp : mark === 'held' ? Clock : pull ? GitPullRequest : Check
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={
        mark === 'needs-you'
          ? (fullText ?? say('Needs you'))
          : mark === 'held'
            ? (fullText ?? say('Waiting'))
            : mark === 'checks-failed'
              ? say('Checks failed')
              : mark === 'checks-running'
                ? say('Checks running')
                : say('Done')
      }
      style={mark === 'done' ? { opacity: 0.55 } : null}
    >
      <GlyphIcon
        size={14}
        color={mark === 'needs-you' ? c.need : mark === 'checks-failed' ? c.bad : c.text2}
        strokeWidth={mark === 'done' ? 1.8 : 2}
      />
    </View>
  )
}

/** A thread at work says how long its turn has run; every other one says when it last moved. */
export function ThreadRowTime({
  chat,
  state: { working, status, tone },
  online,
}: {
  chat: Chat
  state: ThreadRowState
  online: boolean
}) {
  if (chat.pending) return null
  if (working && online)
    return chat.turnStartedAt ? (
      <RunTime startedAt={chat.turnStartedAt} paused={chat.turnPaused} tone={tone} goal={status?.kind === 'goal'} />
    ) : null
  return (
    <T size={font.caption} tone={tone} style={{ fontVariant: ['tabular-nums'] }}>
      {ago(threadTime(chat))}
    </T>
  )
}

/**
 * How long the turn has run, in whole minutes ("4m", "1h 5m"): one update a minute keeps a list of working threads from
 * redrawing every second. While a goal is active it is the goal's time, which runs on across its turns.
 */
function RunTime({
  startedAt,
  paused,
  tone,
  goal,
}: {
  startedAt: number
  paused?: TurnPaused | null
  tone: 'accent' | 'need' | 'bad' | 'text2'
  goal: boolean
}) {
  const clock = workClock(startedAt, paused)
  const { since, why } = clock
  const still = clock.worked !== undefined
  const say = useSay()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (still) return
    // Each minute as it passes since the start, from the start as it is now: a new turn, or a reopened app, reads its
    // own time at once instead of the last one counted.
    setNow(Date.now())
    let timer: ReturnType<typeof setInterval> | undefined
    const first = setTimeout(
      () => {
        setNow(Date.now())
        timer = setInterval(() => setNow(Date.now()), 60_000)
      },
      60_000 - (Math.max(0, Date.now() - since) % 60_000),
    )
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [since, still])
  const minutes = Math.floor(workedFor(clock, now) / 60_000)
  const text = minutes < 1 ? '<1m' : minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
  return (
    <T
      size={font.caption}
      tone={tone}
      style={{ fontVariant: ['tabular-nums'] }}
      accessibilityLabel={why ? pausedHeadline(say, why, text) : workingHeadline(say, { elapsed: text, goal })}
    >
      {text}
    </T>
  )
}
