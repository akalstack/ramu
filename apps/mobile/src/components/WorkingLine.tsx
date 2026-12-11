import { Spinner } from './Spinner'
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { translate } from '@ramu/shared/i18n'
import { elapsedText } from '@ramu/shared/chat/agentActivity'
import { holdsTurn } from '@ramu/shared/chat/helperPresentation'
import { workingHeadline } from '@ramu/shared/chat/turnHeadline'
import { useAppLanguage, useStoreValue } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { control, font, radius, space, useTheme } from '../theme'
import { T, tap } from './ui'
import { Shimmer } from './Motion'
import { Glass } from './Glass'
import { mobileThreadActivity } from '../runtime/threadActivity'
import { StatusGlyph } from './StatusGlyph'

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
  onPress,
}: {
  chat: Chat
  sending?: boolean
  /** The host has the message but has not yet said its turn started: it reads as working, so the line never blanks. */
  starting?: boolean
  inline?: boolean
  /** Inline only: the line counts the turn's time. Off while the turn's own top already counts it. */
  timed?: boolean
  onPress?(): void
}) {
  // The language and whether the host is reachable, not the whole store: a keystroke or another thread leaves it alone.
  const language = useAppLanguage()
  const { c } = useTheme()
  const t = (text: string) => translate(language, text)
  const online = useStoreValue((store) => store.isOnline(chat.computerId))
  const running = chat.status === 'running' && online
  const since = chat.turnStartedAt ?? null
  // Inline, the line says the time only while it counts and no step names what the agent does; otherwise a tick a
  // second would draw the same words again.
  const counts = !inline || (timed && !chat.compacting && (chat.activityLabel ?? 'Working') === 'Working')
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
      <View
        accessibilityRole="text"
        accessibilityLiveRegion="polite"
        // One height from sending to the turn's end, whatever it says, so the end of the chat never shifts under it.
        style={{ height: WORKING_LINE_HEIGHT, justifyContent: 'center' }}
      >
        <Shimmer size={font.control}>
          {counts && running && since
            ? workingHeadline([], (text, values) => translate(language, text, values), {
                elapsed: elapsedText(now - since),
                goal: chat.goal?.status === 'active',
                thinking: chat.step?.label === 'Thinking',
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
    )
  return (
    <Pressable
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
      style={({ pressed }) => ({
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
    </Pressable>
  )
}

/**
 * A pill saying the host is catching up what this phone holds of a list or a thread. Its screen floats it over the
 * content, so nothing moves when it comes and goes. Quieter than the turn's status: nothing is wrong and nothing needs
 * the person, so it neither shimmers nor takes the accent.
 */
export function SyncLine({ what = 'messages', quiet = false }: { what?: 'messages' | 'threads'; quiet?: boolean }) {
  const language = useAppLanguage()
  const { c } = useTheme()
  const label =
    what === 'threads'
      ? translate(language, 'Catching up on threads…')
      : translate(language, 'Catching up on messages…')
  // Under a header: the page's own background and caption text, a line rather than a control.
  if (quiet)
    return (
      <View
        pointerEvents="none"
        accessible
        accessibilityRole="text"
        accessibilityLabel={label}
        accessibilityLiveRegion="polite"
        style={{ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: space.xs }}
      >
        <Spinner size="small" color={c.text3} style={{ transform: [{ scale: 0.6 }] }} />
        <T size={font.caption} tone="text3" numberOfLines={1}>
          {label}
        </T>
      </View>
    )
  return (
    <View pointerEvents="none" style={{ alignItems: 'center', flexShrink: 1 }}>
      {/* The composer's glass, so it reads as part of the controls floating over the conversation. */}
      <Glass floating radius={radius.full}>
        <View
          accessible
          accessibilityRole="text"
          accessibilityLabel={label}
          accessibilityLiveRegion="polite"
          style={{
            height: control.floating,
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.s,
            paddingHorizontal: space.m,
          }}
        >
          <Spinner size="small" color={c.text2} style={{ transform: [{ scale: 0.75 }] }} />
          <T size={font.control} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
            {label}
          </T>
        </View>
      </Glass>
    </View>
  )
}
