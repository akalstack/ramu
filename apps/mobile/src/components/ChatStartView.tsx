import { View } from 'react-native'
import { useSay } from '../i18n'
import { font, space } from '../theme'
import { StartMark } from './StartMark'
import { T } from './ui'

/** What a chat shows before its first message, as on the desktop: Ramu's mark, what to write and what Ramu does with it. */
export function ChatStartView() {
  const say = useSay()
  return (
    <View testID="chat-start" style={{ alignItems: 'center', gap: space.s, padding: space.s }}>
      <View>
        <StartMark mark={{ kind: 'ramu' }} size={44} />
      </View>
      <T size={font.hero} weight="600" style={{ letterSpacing: -0.5, textAlign: 'center' }}>
        {say('What do you want to get done?')}
      </T>
      <T tone="text2" size={font.control} style={{ textAlign: 'center', lineHeight: 19 }}>
        {say(
          'Ramu plans the work, starts threads in your repositories and keeps track of them. You can also just ask a question.',
        )}
      </T>
    </View>
  )
}
