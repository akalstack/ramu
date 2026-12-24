import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { translate } from '@ramu/shared/i18n'
import { elapsedText } from '@ramu/shared/chat/agentActivity'
import { holdsTurn } from '@ramu/shared/chat/helperPresentation'
import { workingHeadline } from '@ramu/shared/chat/turnHeadline'
import { useAppLanguage, useStoreValue } from '../runtime/store'
import { useMoveCommand } from '../runtime/useMoveCommand'
import { isMovableCall } from '@ramu/shared/chat/workRow'
import { queuedCall } from '@ramu/shared/chat/threadStatus'
import { QuietLink } from './QuietLink'
import type { Chat } from '../runtime/types'
import { font, radius, space, useTheme } from '../theme'
import { T, tap } from './ui'
import { TouchRow } from './TouchRow'
import { Shimmer } from './Motion'
import { WorkRowIcon } from './Transcript'
import { mobileThreadActivity } from '../runtime/threadActivity'
import { StatusGlyph } from './StatusGlyph'
import { FloatingPill } from './FloatingPill'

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
  timed = true,
  callShown,
  onPress,
}: {
  chat: Chat
  sending?: boolean
  /** The host has the message but has not yet said its turn started: it reads as working, so the line never blanks. */
  starting?: boolean
  inline?: boolean
  /** Inline only: the line counts the turn's time. Off while the turn's own top already counts it. */
  timed?: boolean
  /** Inline only: tool calls are hidden, so the line says the latest one. */
  callShown?: boolean
  onPress?(): void
}) {
  // The language and whether the host is reachable, not the whole store: a keystroke or another thread leaves it alone.
  const language = useAppLanguage()
  const { c } = useTheme()
  const t = (text: string) => translate(language, text)
  const online = useStoreValue((store) => store.isOnline(chat.computerId))
  const running = chat.status === 'running' && online
  const since = chat.turnStartedAt ?? null
  const call =
    callShown && running && !chat.compacting && (chat.activityLabel ?? 'Working') === 'Working' ? chat.call : null
  // With tool calls hidden no row carries "Run in background", so this line does.
  const move = useMoveCommand(chat)
  const movableId =
    inline && callShown && move
      ? chat.items.findLast(
          (item) =>
            item.kind === 'tool' &&
            item.status === 'in_progress' &&
            isMovableCall(item.source.name, !!queuedCall(chat.hold, item.id)),
        )?.id
      : undefined
  // Inline, the line says the time only while it counts and no step names what the agent does; otherwise a tick a
  // second would draw the same words again.
  const counts = !inline || (timed && !call && !chat.compacting && (chat.activityLabel ?? 'Working') === 'Working')
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!running || !since || !counts) return
    // Reconnecting shows the real time at once, not the one it stopped at.
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running, since, counts])
  // The lead finished its turn but sub-agents it started, or commands it said it is waiting on, are still at work: the
  // thread is waiting on them, not done. Other background commands such as a dev server are not waited on; their own
  // pill shows them.
  const agentsAtWork =
    !running && !sending && online ? mobileThreadActivity(chat, online).helpers.filter(holdsTurn) : []
  const waitingOn =
    !running && !sending && online ? [...agentsAtWork, ...(chat.awaited ?? []).filter(holdsTurn)] : agentsAtWork
  if (inline && waitingOn.length)
    return (
      <View
        accessibilityRole="text"
        accessibilityLiveRegion="polite"
        style={{ height: WORKING_LINE_HEIGHT, justifyContent: 'center' }}
      >
        <Shimmer size={font.control}>
          {waitingOn.length === 1
            ? translate(language, 'Waiting on {0}', { 0: waitingOn[0]!.name })
            : translate(
                language,
                agentsAtWork.length === waitingOn.length ? 'Waiting on {0} agents' : 'Waiting on {0} tasks',
                { 0: String(waitingOn.length) },
              )}
        </Shimmer>
      </View>
    )
  // From the moment a message is sent, so the pill does not wait for the host to report the turn.
  // Inline, the line keeps its height while idle too, so sending a message does not add a row to the end of the chat
  // and move the transcript under it.
  const working = running || (!!starting && online)
  if (!working && !(sending && online)) return inline ? <View style={{ height: WORKING_LINE_HEIGHT }} /> : null
  const step = chat.compacting
    ? { label: 'Compacting context…' }
    : running
      ? (chat.step ?? { label: 'Working' })
      : { label: 'Sending…' }
  // The desktop's ChatStatus: what the agent is doing, shimmering at the end of the turn, nothing to tap. How long the
  // turn took shows on the row it folds into.
  if (inline)
    return (
      // One height from sending to the turn's end, whatever it says, so the end of the chat never shifts under it.
      <View style={{ height: WORKING_LINE_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        {call ? <WorkRowIcon icon={call.icon} color={c.text2} /> : null}
        <View accessibilityRole="text" accessibilityLiveRegion="polite" style={{ flexShrink: 1 }}>
          <Shimmer size={font.control}>
            {call
              ? 'words' in call
                ? call.words
                : translate(language, call.label, call.values)
              : counts && running && since
                ? workingHeadline((text, values) => translate(language, text, values), {
                    elapsed: elapsedText(now - since),
                    goal: chat.goal?.status === 'active',
                  })
                : t(
                    working
                      ? chat.compacting
                        ? 'Compacting context…'
                        : chat.step?.label === 'Thinking'
                          ? 'Thinking'
                          : (chat.activityLabel ?? 'Working')
                      : 'Sending…',
                  )}
          </Shimmer>
        </View>
        {movableId && move ? (
          <QuietLink
            key={movableId}
            label={t('Run in background')}
            busyLabel={t('Moving to background…')}
            hint={t('Let the agent carry on while this keeps running')}
            onPress={() => move(movableId)}
          />
        ) : null}
      </View>
    )
  return (
    <TouchRow
      height={28}
      outer={{ flexShrink: 0, maxWidth: 320 }}
      accessibilityLiveRegion="polite"
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={[t(step.label), step.detail, since ? elapsedText(now - since) : null]
        .filter(Boolean)
        .join(', ')}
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
      {running && since ? (
        <T size={font.caption} tone="text2" style={{ fontVariant: ['tabular-nums'] }}>
          {elapsedText(now - since)}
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
