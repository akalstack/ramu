import { useRef, type RefObject } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'
import { Pressable as NativePressable } from 'react-native-gesture-handler'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { nextWaiting } from '@ramu/shared/needsYouOrder'
import { ArrowRight } from '../icons'
import { useSay } from '../i18n'
import { waitingOrder } from '../runtime/nextWaiting'
import { useTriageItems } from '../runtime/needsYouWaiting'
import { threadRoute } from '../runtime/splitLayout'
import { useLatestStore } from '../runtime/store'
import { control, font, radius, slopFor, space, useTheme } from '../theme'
import { Glass } from './Glass'
import { PressGrow } from './Motion'
import { T, tap } from './ui'

const HEIGHT = control.floating

/**
 * Over the transcript, once the thread on screen no longer waits on the person and others do: opens the next thread
 * that needs them, across hosts, in Needs you's order, with how many wait. It floats, so the transcript never moves
 * for it. `goRef` holds the step to the next one, so a hardware keyboard's Command-Enter can send and move on.
 */
export function NextWaitingPill({
  host,
  taskId,
  style,
  goRef,
}: {
  host: string
  taskId: string
  style?: StyleProp<ViewStyle>
  goRef?: RefObject<(() => void) | null>
}) {
  const say = useSay()
  const { c } = useTheme()
  const latest = useLatestStore()
  const router = useRouter()
  const { from } = useLocalSearchParams<{ from?: string }>()
  const order = waitingOrder(useTriageItems(null))
  // Where this thread was last listed, so once it is answered Next is the one that moved up into its place.
  const last = useRef<number | null>(null)
  const at = order.findIndex((entry) => entry.host === host && entry.taskId === taskId)
  if (at >= 0) last.current = at
  const { waits, others, next } = nextWaiting(order, { host, taskId }, last.current)
  // Replaced rather than pushed, so Back still returns to where the person came from, not through each one.
  const go = next
    ? () =>
        router.replace(
          threadRoute(latest().resolveChat(next.host, next.taskId), from === 'needs-you' ? 'needs-you' : 'threads'),
        )
    : null
  if (goRef) goRef.current = go
  if (waits || !go) return null
  // Says what the step opens and how many wait, in the desktop header's words.
  const label = others === 1 ? say('Next: 1 thread needs you') : say('Next: {0} threads need you', { 0: others })
  return (
    <View style={[{ flexShrink: 1 }, style]}>
      <NativePressable
        accessibilityRole="button"
        accessibilityLabel={label}
        hitSlop={slopFor(HEIGHT)}
        onPress={() => {
          tap()
          go()
        }}
      >
        {({ pressed }) => (
          <PressGrow pressed={pressed}>
            <Glass floating radius={radius.full}>
              <View
                style={{
                  height: HEIGHT,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space.xs,
                  paddingHorizontal: space.m,
                }}
              >
                <T size={font.control} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
                  {label}
                </T>
                <ArrowRight size={14} color={c.text2} />
              </View>
            </Glass>
          </PressGrow>
        )}
      </NativePressable>
    </View>
  )
}
