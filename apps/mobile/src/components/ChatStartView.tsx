import { useState } from 'react'
import { View } from 'react-native'
import { chatGreeting, chatStarters } from '@ramu/shared/chat/chatStart'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { STANDALONE } from '../runtime/types'
import { font, space } from '../theme'
import { StartMark } from './StartMark'
import { Button, T } from './ui'

/**
 * What a chat shows before its first message, as on the desktop: Ramu's mark, a greeting for the time of day and a few
 * starting points from what `computerId` already knows. A starting point only fills the message box.
 */
export function ChatStartView({ computerId, onPick }: { computerId: string; onPick: (text: string) => void }) {
  const say = useSay()
  const store = useStore()
  const [hour] = useState(() => new Date().getHours())
  const starters = chatStarters(
    store.chats.filter((chat) => chat.computerId === computerId),
    store.projects.filter(
      (project) => project.computerId === computerId && project.id !== `${computerId}:${STANDALONE}`,
    ),
    say,
  )
  return (
    <View testID="chat-start" style={{ alignItems: 'center', gap: space.s, padding: space.s }}>
      <View>
        <StartMark mark={{ kind: 'ramu' }} size={44} />
      </View>
      <T size={font.hero} weight="600" style={{ letterSpacing: -0.5, textAlign: 'center' }}>
        {chatGreeting(hour, say)}
      </T>
      <T tone="text2" size={font.control} style={{ textAlign: 'center', lineHeight: 19 }}>
        {say('Ask a question, start work in a project, review pull requests or check on your threads.')}
      </T>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          justifyContent: 'center',
          gap: space.s,
          marginTop: space.s,
          alignSelf: 'stretch',
        }}
      >
        {starters.map((starter) => (
          <Button
            key={starter.key}
            kind="secondary"
            size="sm"
            title={starter.label}
            accessibilityHint={starter.text}
            onPress={() => onPick(starter.text)}
          />
        ))}
      </View>
    </View>
  )
}
