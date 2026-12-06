import { ScrollView } from 'react-native'
import { useRouter } from 'expo-router'
import { isRamuChat } from '@ramu/shared/workThreads'
import { CircleCheck, Loader } from '../icons'
import { ago, useSay } from '../i18n'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { homeStrip } from '../runtime/homeStrip'
import { useStore } from '../runtime/store'
import { space } from '../theme'
import { useOpenThread } from './paneContext'
import { Chip } from './ui'

/**
 * Above Ramu's chat, as on the desktop's home: the threads running now, each one tap from open, and what finished since
 * the last visit. Absent when nothing is going on.
 */
export function HomeLive() {
  const say = useSay()
  const router = useRouter()
  const openThread = useOpenThread()
  const { chats } = useStore()
  const { needsYou, visit } = useBackgroundWork()
  const chatOf = (id: string) => chats.find((chat) => chat.id === id)
  const strip = homeStrip(needsYou, visit, (chat) => {
    const full = chatOf(chat.id)
    return !!full && isRamuChat(full)
  })
  if (!strip) return null
  const work = () => router.navigate('/work')
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityLabel={say('What is going on')}
      contentContainerStyle={{ gap: space.s, paddingHorizontal: space.l, paddingTop: space.s, paddingBottom: space.xs }}
    >
      {strip.running.map((chat) => {
        const title = chatOf(chat.id)?.title || say('Untitled thread')
        return (
          <Chip
            key={chat.id}
            small
            icon={Loader}
            label={`${title} · ${ago(chat.lastActiveAt)}`}
            maxLabelWidth={220}
            accessibilityLabel={say('Running: {0}', { 0: title })}
            onPress={() => openThread(chat.id)}
          />
        )
      })}
      {strip.more ? <Chip small label={say('+{0} running', { 0: strip.more })} onPress={work} /> : null}
      {strip.finished ? (
        <Chip
          small
          icon={CircleCheck}
          label={
            strip.finished === 1
              ? say('1 finished since your last visit')
              : say('{0} finished since your last visit', { 0: strip.finished })
          }
          onPress={work}
        />
      ) : null}
    </ScrollView>
  )
}
