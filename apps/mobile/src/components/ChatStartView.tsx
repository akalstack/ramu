import { useState } from 'react'
import { View } from 'react-native'
import { useSay } from '../i18n'
import { font, space } from '../theme'
import { StartMark } from './StartMark'
import { T } from './ui'

/**
 * What a chat shows before its first message: Ramu's mark and what to write, on one line that shrinks to fit. Given the
 * `room` it has, it goes rather than being cut off by the message box.
 */
export function ChatStartView({ room }: { room?: number }) {
  const say = useSay()
  const [height, setHeight] = useState<number>()
  if (room !== undefined && height !== undefined && height > room) return null
  return (
    <View
      testID="chat-start"
      onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
      style={{ alignItems: 'center', gap: space.s, padding: space.s }}
    >
      <View>
        <StartMark mark={{ kind: 'ramu' }} size={44} />
      </View>
      <T
        size={font.hero}
        weight="600"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.6}
        style={{ letterSpacing: -0.5, textAlign: 'center' }}
      >
        {say('What do you want to get done?')}
      </T>
    </View>
  )
}
