import { useState } from 'react'
import { View } from 'react-native'
import { useSay } from '../i18n'
import { font, space } from '../theme'
import { StartMark } from './StartMark'
import { T } from './ui'

/**
 * What a chat shows before its first message, as on the desktop: Ramu's mark, what to write and what Ramu does with it.
 * Given the `room` it has, it is never cut off by the message box: without room for all of it the explanation goes, and
 * then the rest.
 */
export function ChatStartView({ room }: { room?: number }) {
  const say = useSay()
  // How tall it is with the explanation, and without, each known once it has been drawn.
  const [heights, setHeights] = useState<{ all?: number; short?: number }>({})
  const fits = (height: number | undefined) => room === undefined || height === undefined || height <= room
  const all = fits(heights.all)
  if (!all && !fits(heights.short)) return null
  return (
    <View
      testID="chat-start"
      onLayout={(event) => {
        const height = event.nativeEvent.layout.height
        setHeights((known) => (all ? { ...known, all: height } : { ...known, short: height }))
      }}
      style={{ alignItems: 'center', gap: space.s, padding: space.s }}
    >
      <View>
        <StartMark mark={{ kind: 'ramu' }} size={44} />
      </View>
      <T size={font.hero} weight="600" style={{ letterSpacing: -0.5, textAlign: 'center' }}>
        {say('What do you want to get done?')}
      </T>
      {all ? (
        <T tone="text2" size={font.control} style={{ textAlign: 'center', lineHeight: 19 }}>
          {say(
            'Ramu plans the work, starts threads in your repositories and keeps track of them. You can also just ask a question.',
          )}
        </T>
      ) : null}
    </View>
  )
}
