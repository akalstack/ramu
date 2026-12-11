import { useRef } from 'react'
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
import { font, radius, slopFor, space, useTheme } from '../theme'
import { Glass } from './Glass'
import { PressGrow } from './Motion'
import { T, tap } from './ui'

const HEIGHT = 32

/**
 * Over the transcript, once the thread on screen no longer waits on the person and others do: opens the next thread
 * that needs them, across hosts, in Needs you's order, with how many wait. It floats, so the transcript never moves
 * for it.
 */
export function NextWaitingPill({
  host,
  taskId,
  style,
}: {
  host: string
  taskId: string
  style?: StyleProp<ViewStyle>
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
  if (waits || !next) return null
  const label = say('Next waiting ({0})', { 0: others })
  return (
    <View style={style}>
      <NativePressable
        accessibilityRole="button"
        accessibilityLabel={label}
        hitSlop={slopFor(HEIGHT)}
        onPress={() => {
          tap()
          // Replaced rather than pushed, so Back still returns to where the person came from, not through each one.
          router.replace(
            threadRoute(latest().resolveChat(next.host, next.taskId), from === 'needs-you' ? 'needs-you' : 'threads'),
          )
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
                <T size={font.control} tone="text2" numberOfLines={1}>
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
