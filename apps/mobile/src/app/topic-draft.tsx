import { useState } from 'react'
import { View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { startMark } from '@ramu/shared/startMark'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { ramuChatHost, ramuChatRoute } from '../runtime/ramuHosts'
import { startDraftTopic } from '../runtime/topicDraft'
import { font, space } from '../theme'
import { Composer } from '../components/Composer'
import { Header, Screen } from '../components/Screen'
import { KeyboardPadding } from '../components/Keyboard'
import { ReadableColumn } from '../components/ReadableColumn'
import { StartMark } from '../components/StartMark'
import { T } from '../components/ui'

/** The draft's message box keeps its words apart from every chat's, per host. */
const draftKey = (host: string) => `${host}:topic-draft`

/**
 * **+ New topic**, as on the desktop: an empty topic's start and its message box, with nothing made on the host. Sending
 * makes the topic, opens it in this screen's place and sends it the message, which names it and picks its emoji. Back
 * lets the draft go.
 */
export default function TopicDraftScreen() {
  const say = useSay()
  const router = useRouter()
  const store = useStore()
  const insets = useSafeAreaInsets()
  const params = useLocalSearchParams<{ host?: string }>()
  const host = ramuChatHost(params.host, store.computers, store.selected)
  const [sending, setSending] = useState(false)
  const send = async (text: string) => {
    if (!host || sending) return false
    setSending(true)
    try {
      // A topic that could not be made throws, and the composer puts the words back.
      const result = await startDraftTopic(
        {
          topics: () => store.invoke(host, 'ramuChat.topics'),
          create: (title) => store.invoke(host, 'ramuChat.topicCreate', { title }),
          sessions: (taskId) => store.invoke(host, 'agent.list', taskId),
          submit: (sessionId, words) => store.invoke(host, 'agent.submit', sessionId, words, 'queue', [], []),
        },
        text,
      )
      store.setDraft(draftKey(host), '')
      // A message that did not go out waits in the topic's own message box, to send from there.
      if (!result.sent) {
        store.setDraft(`${host}:chat:${result.topic.taskId}`, text)
        showError(
          result.error instanceof Error && result.error.message.startsWith('The topic’s chat')
            ? say('The topic’s chat did not start. Open it and send your message again.')
            : String(result.error instanceof Error ? result.error.message : result.error),
        )
      }
      router.replace(ramuChatRoute(result.topic.id, host))
    } finally {
      setSending(false)
    }
  }
  return (
    <Screen bg="window" scrollable={false}>
      <Header align="left" title={say('New topic')} />
      <KeyboardPadding style={{ flex: 1 }}>
        {/* Drawn as an empty topic's chat starts: the plain # mark, its name to be, and what a topic is for. */}
        <View style={{ flex: 1, justifyContent: 'flex-end', paddingHorizontal: space.l, paddingBottom: space.l }}>
          <View style={{ alignItems: 'flex-start', gap: space.s }}>
            <StartMark mark={startMark({ kind: 'chat', topic: {} })} size={44} />
            <T size={font.heading} weight="600">
              {say('New topic')}
            </T>
            <T tone="text2" size={font.control}>
              {say('A chat kept to this subject. Threads it starts report back here.')}
            </T>
          </View>
        </View>
        <ReadableColumn style={{ paddingBottom: Math.max(insets.bottom, space.s) }}>
          {host ? (
            <Composer
              computerId={host}
              draftKey={draftKey(host)}
              running={sending}
              textOnly
              autoFocus
              offline={!store.isOnline(host)}
              model={{ provider: 'claude-code', model: '', effort: '' }}
              onModel={() => {}}
              onSend={(text) => send(text)}
              placeholder={say('Ask Ramu')}
            />
          ) : null}
        </ReadableColumn>
      </KeyboardPadding>
    </Screen>
  )
}
