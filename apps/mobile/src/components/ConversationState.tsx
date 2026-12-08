import { View } from 'react-native'
import type { ConversationLoad } from '@ramu/shared/chat/conversationLoad'
import { CircleAlert, CloudOff, RotateCcw } from '../icons'
import { useSay } from '../i18n'
import { font, space, useTheme } from '../theme'
import { LoadingMark } from './AnimatedMark'
import { Button, T } from './ui'

/** Centered Ramu loading mark shown while a conversation's first read is on the way. */
export function ConversationLoading() {
  const say = useSay()
  const { c } = useTheme()
  return (
    <View
      testID="conversation-loading"
      style={{ flex: 1, minHeight: 160, alignItems: 'center', justifyContent: 'center', padding: space.xl }}
    >
      <LoadingMark color={c.text2} label={say('Loading conversation')} />
    </View>
  )
}

/**
 * What a conversation shows while it has no messages to draw: Ramu's loading mark while it loads, why it could not load
 * with Retry, that its host is away, or that it has no messages. Threads, Ramu's chat and topics all use it, as the
 * desktop does, with the same words.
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
  if (state === 'loading') return <ConversationLoading />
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
