import { useEffect } from 'react'
import { View } from 'react-native'
import Reanimated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import type { ConversationLoad } from '@ramu/shared/chat/conversationLoad'
import { CircleAlert, CloudOff, RotateCcw } from '../icons'
import { useSay } from '../i18n'
import { font, radius, space, useTheme } from '../theme'
import { Button, T } from './ui'

/** Your message, then the reply's lines, as a thread draws them, so the loaded rows take the placeholder's place. */
const TURNS = [
  { bubble: '58%', lines: ['92%', '78%', '54%'] },
  { bubble: '42%', lines: ['88%', '64%'] },
  { bubble: '66%', lines: ['90%', '72%', '48%'] },
] as const

/** The thread's shape while its first read is on the way. */
export function ConversationSkeleton() {
  const say = useSay()
  const { c } = useTheme()
  const pulse = useSharedValue(1)
  useEffect(() => {
    pulse.value = withRepeat(withTiming(0.55, { duration: 900 }), -1, true)
    return () => cancelAnimation(pulse)
  }, [pulse])
  const fade = useAnimatedStyle(() => ({ opacity: pulse.value }))
  const bar = { backgroundColor: c.fill, borderRadius: radius.s, height: 12 }
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={say('Loading conversation')}
      testID="conversation-loading"
      style={{ paddingHorizontal: space.l, paddingTop: space.l }}
    >
      <Reanimated.View style={[{ gap: space.l }, fade]}>
        {TURNS.map((turn, index) => (
          <View key={index} style={{ gap: space.m }}>
            <View style={{ alignItems: 'flex-end' }}>
              <View style={{ backgroundColor: c.fill, borderRadius: radius.l, height: 36, width: turn.bubble }} />
            </View>
            <View style={{ gap: space.s }}>
              {turn.lines.map((width, line) => (
                <View key={line} style={[bar, { width }]} />
              ))}
            </View>
          </View>
        ))}
      </Reanimated.View>
    </View>
  )
}

/**
 * What a conversation shows while it has no messages to draw: its shape while it loads, why it could not load with
 * Retry, that its host is away, or that it has no messages. Threads, Ramu's chat and topics all use it, as the desktop
 * does, with the same words.
 */
export function ConversationState({
  state,
  error,
  hostName,
  onRetry,
}: {
  state: ConversationLoad
  error?: string | null
  hostName: string
  onRetry?: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  if (state === 'ready') return null
  if (state === 'loading') return <ConversationSkeleton />
  if (state === 'empty')
    return (
      <View testID="conversation-empty" style={{ alignItems: 'center', padding: space.xl }}>
        <T tone="muted" size={font.control}>
          {say('No messages yet')}
        </T>
      </View>
    )
  const offline = state === 'offline'
  const Icon = offline ? CloudOff : CircleAlert
  return (
    <View
      testID={`conversation-${state}`}
      accessibilityRole={offline ? 'summary' : 'alert'}
      style={{ alignItems: 'center', paddingVertical: space.xl * 2, paddingHorizontal: space.xl, gap: space.s }}
    >
      <Icon size={24} color={offline ? c.muted : c.bad} />
      <T weight="600" style={{ textAlign: 'center' }}>
        {offline ? say('{0} is not reachable', { 0: hostName }) : say('This conversation could not load')}
      </T>
      {offline || error ? (
        <T tone="muted" size={font.control} style={{ textAlign: 'center', lineHeight: 19 }}>
          {offline ? say('This conversation opens by itself once the host is back.') : error}
        </T>
      ) : null}
      {!offline && onRetry ? (
        <Button
          kind="secondary"
          icon={RotateCcw}
          title={say('Retry')}
          onPress={onRetry}
          style={{ marginTop: space.s }}
        />
      ) : null}
    </View>
  )
}
