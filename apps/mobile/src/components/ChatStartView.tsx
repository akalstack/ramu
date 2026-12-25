import { useState } from 'react'
import { View } from 'react-native'
import { chatGreeting } from '@ramu/shared/chat/chatStart'
import { useSay } from '../i18n'
import { font, space } from '../theme'
import { StartMark } from './StartMark'
import { T } from './ui'

/** What a chat shows before its first message, as on the desktop: Ramu's mark, a greeting and what a chat can do. */
export function ChatStartView() {
  const say = useSay()
  const [hour] = useState(() => new Date().getHours())
  return (
    <View testID="chat-start" style={{ alignItems: 'center', gap: space.s, padding: space.s }}>
      <View>
        <StartMark mark={{ kind: 'ramu' }} size={44} />
      </View>
      <T size={font.hero} weight="600" style={{ letterSpacing: -0.5, textAlign: 'center' }}>
        {chatGreeting(hour, say)}
      </T>
      <T tone="text2" size={font.control} style={{ textAlign: 'center', lineHeight: 19 }}>
        {say('Ask a question, start work in a repository, review pull requests or check on your threads.')}
      </T>
    </View>
  )
}
