import { useLayoutEffect } from 'react'
import { View } from 'react-native'
import Reanimated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated'
import { LOADING_DELAY_MS } from '@ramu/shared/loadState'
import type { ConversationLoad } from '@ramu/shared/chat/conversationLoad'
import { CircleAlert, CloudOff, RotateCcw } from '../icons'
import { useSay } from '../i18n'
import { font, space, useTheme } from '../theme'
import { EXIT_MS } from '../runtime/motionPhysics'
import { useOpenLimit } from '../runtime/useOpenLimit'
import { LoadingMark } from './AnimatedMark'
import { Button, T } from './ui'

/**
 * Centered Ramu loading mark shown while a conversation cannot be drawn yet; `onLate` once that has taken too long. The
 * mark is part of the first frame and its delay runs on the UI thread, so it appears on time while JavaScript is still
 * busy with a long thread; a timer that adds it later waits behind that work and leaves the screen blank.
 */
export function ConversationLoading({ onLate }: { onLate: () => void }) {
  const say = useSay()
  const { c } = useTheme()
  useOpenLimit(onLate)
  const opacity = useSharedValue(0)
  useLayoutEffect(() => {
    opacity.value = withDelay(LOADING_DELAY_MS, withTiming(1, { duration: EXIT_MS }))
    return () => cancelAnimation(opacity)
  }, [opacity])
  const appear = useAnimatedStyle(() => ({ opacity: opacity.value }))
  return (
    <Reanimated.View
      testID="conversation-loading"
      style={[{ flex: 1, minHeight: 160, alignItems: 'center', justifyContent: 'center', padding: space.xl }, appear]}
    >
      <LoadingMark color={c.text2} label={say('Loading conversation')} />
    </Reanimated.View>
  )
}

/**
 * What a conversation shows while it has no messages to draw: Ramu's loading mark while it first loads, why it could not
 * load with Retry, that its host is away, or that it has no messages, as the desktop says it.
 */
export function ConversationState({
  state,
  error,
  hostName,
  onRetry,
  onLate,
}: {
  state: ConversationLoad
  error?: string | null
  hostName: string
  onRetry?: () => void
  onLate: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  if (state === 'ready') return null
  if (state === 'loading') return <ConversationLoading onLate={onLate} />
  if (state === 'empty')
    return (
      <View testID="conversation-empty" style={{ alignItems: 'center', padding: space.xl }}>
        <T tone="text2" size={font.control}>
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
      <Icon size={24} color={offline ? c.text2 : c.bad} />
      <T weight="600" style={{ textAlign: 'center' }}>
        {offline ? say('{0} is not reachable', { 0: hostName }) : say('This conversation could not load')}
      </T>
      {offline || error ? (
        <T tone="text2" size={font.control} style={{ textAlign: 'center', lineHeight: 19 }}>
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
