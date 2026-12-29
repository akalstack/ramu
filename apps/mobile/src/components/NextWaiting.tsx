import { useEffect, useRef, useSyncExternalStore, type RefObject } from 'react'
import type { StyleProp, ViewStyle } from 'react-native'
import { Pressable as NativePressable } from 'react-native-gesture-handler'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { asksOnScreen, nextGivesWay, subscribeAsksOnScreen } from '@ramu/shared/asksOnScreen'
import { nextWaiting, nextWaitingPhrase, type WaitingThread } from '@ramu/shared/needsYouOrder'
import { nextReasonText } from '@ramu/shared/needsYouReasons'
import { ArrowRight } from '../icons'
import { useSay } from '../i18n'
import { waitingOrder } from '../runtime/nextWaiting'
import { useTriageItems } from '../runtime/needsYouWaiting'
import { pullRequestRoute, waitingRoute } from '../runtime/splitLayout'
import { useLatestStore, useStore } from '../runtime/store'
import { font, slopFor, useTheme } from '../theme'
import { FLOATING_PILL_HEIGHT, FloatingPill } from './FloatingPill'
import { PressGrow, Presence } from './Motion'
import { T, tap } from './ui'

const HEIGHT = FLOATING_PILL_HEIGHT

/**
 * Over the transcript, once the thread on screen no longer waits on the person and others do: goes to the next thread
 * that needs them, or to its question on a card here, across hosts, in Needs you's order, and says what waits there. It gives way while that thread's card,
 * or anything being answered, is on screen. It floats over the box and the
 * transcript's end makes room for it (`onShown`). `goRef` holds the step to the next one, so a hardware keyboard's Command-Enter can send and move on.
 */
export function NextWaitingPill({
  host,
  taskId,
  style,
  goRef,
  showCard,
  onShown,
}: {
  host: string
  taskId: string
  style?: StyleProp<ViewStyle>
  goRef?: RefObject<(() => void) | null>
  /** Goes to a waiting thread's question on a card in this conversation, with its form open; false when none shows it. */
  showCard?: (thread: WaitingThread) => boolean
  /** Whether the pill is on screen, so the transcript's end can make room for it. */
  onShown?: (shown: boolean) => void
}) {
  const say = useSay()
  const { c } = useTheme()
  const latest = useLatestStore()
  const router = useRouter()
  const { from } = useLocalSearchParams<{ from?: string }>()
  const order = waitingOrder(useTriageItems(null), useStore().chats)
  // Where this thread was last listed, so once it is answered Next is the one that moved up into its place.
  const last = useRef<number | null>(null)
  const at = order.findIndex((entry) => entry.host === host && entry.taskId === taskId)
  if (at >= 0) last.current = at
  const { waits, others, chats, next } = nextWaiting(order, { host, taskId }, last.current)
  const reason = next?.reasons?.[0]
  // Replaced rather than pushed, so Back still returns to where the person came from, not through each one.
  const go = next
    ? () => {
        if (showCard?.(next)) return
        const id = latest().resolveChat(next.host, next.taskId)
        router.replace(waitingRoute(id, from === 'needs-you' ? 'needs-you' : 'threads', reason))
        // Its review comes up over the thread, so Back leaves the person in the thread with Next.
        if (reason?.kind === 'pull-request') router.push(pullRequestRoute(id, reason.pullRequest))
      }
    : null
  if (goRef) goRef.current = go
  const asks = useSyncExternalStore(subscribeAsksOnScreen, asksOnScreen)
  const shown = !waits && !!go && !nextGivesWay(asks, next)
  useEffect(() => {
    onShown?.(shown)
    return () => onShown?.(false)
  }, [shown, onShown])
  const phrase = nextWaitingPhrase(others, chats)
  const count = say(phrase.text, phrase.values)
  // What comes next, once its thread has a name to say it with; a long one ends in an ellipsis.
  const label = reason && next?.title ? nextReasonText(reason, next.title, say) : count
  return (
    <Presence visible={shown} fade={false} style={[{ flexShrink: 1 }, style]}>
      <NativePressable
        accessibilityRole="button"
        accessibilityLabel={label === count ? count : `${label}. ${count}`}
        hitSlop={slopFor(HEIGHT)}
        onPress={() => {
          tap()
          go?.()
        }}
      >
        {({ pressed }) => (
          <PressGrow pressed={pressed}>
            <FloatingPill>
              <T size={font.control} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
                {label}
              </T>
              <ArrowRight size={14} color={c.text2} />
            </FloatingPill>
          </PressGrow>
        )}
      </NativePressable>
    </Presence>
  )
}
