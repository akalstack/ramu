import { useState } from 'react'
import { Alert } from 'react-native'
import { followTargets } from '@ramu/shared/workspace/followTargets'
import { matchesWords } from '@ramu/shared/search/matchWords'
import { MessageSquareShare } from '../icons'
import { useStore } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { useSay } from '../i18n'
import { Sheet, T } from './ui'
import { SheetGroup, SheetOption } from './SheetOptions'
import { space } from '../theme'

/** A long list draws this many threads until the search narrows it. */
const SHOWN = 40

/**
 * **Follow in chat…**: the person picks one of their chats or another thread, which takes this thread's reports from
 * then on. Their chats come first; every word typed narrows both lists.
 */
export function FollowThreadSheet({ chat, open, onClose }: { chat: Chat; open: boolean; onClose: () => void }) {
  const say = useSay()
  const store = useStore()
  const [query, setQuery] = useState('')
  // A chat's own id is the phone's; the host knows each thread by its task id, which links and follows name.
  const tasks = store.chats
    .filter((entry) => entry.computerId === chat.computerId)
    .map((entry) => ({ ...entry, id: entry.taskId }))
  const targets = followTargets({ ...chat, id: chat.taskId }, tasks)
  const match = (entry: Chat) => matchesWords(`${entry.title} ${entry.channel?.name ?? ''}`, query)
  const chats = targets.chats.filter(match)
  const threads = targets.threads.filter(match)
  const pick = (followerId: string) => {
    onClose()
    setQuery('')
    void store
      .invoke(chat.computerId, 'threads.follow', chat.taskId, followerId)
      .then(() => store.refresh(chat.computerId))
      .catch((error: unknown) =>
        Alert.alert(say('Could not update thread'), error instanceof Error ? error.message : String(error)),
      )
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={say('Follow in project')}
      search={{ value: query, onChangeText: setQuery, placeholder: say('Search threads…') }}
    >
      <T tone="text2" style={{ paddingHorizontal: space.l + 4, paddingTop: space.s }}>
        {say('Its reports go to the thread you pick, as well as any it reports to now.')}
      </T>
      {chats.length ? (
        <SheetGroup title={say('Projects')}>
          {chats.map((entry) => (
            <SheetOption
              key={entry.id}
              icon={MessageSquareShare}
              title={entry.title}
              help={entry.channel && !entry.channel.inApp ? entry.channel.name : undefined}
              onPress={() => pick(entry.id)}
            />
          ))}
        </SheetGroup>
      ) : null}
      {threads.length ? (
        <SheetGroup
          title={say('Another thread')}
          footer={threads.length > SHOWN ? say('Search to find more threads') : undefined}
        >
          {threads.slice(0, SHOWN).map((entry) => (
            <SheetOption key={entry.id} title={entry.title} onPress={() => pick(entry.id)} />
          ))}
        </SheetGroup>
      ) : null}
      {!chats.length && !threads.length ? (
        <T tone="text2" style={{ padding: space.l + 4 }}>
          {say('No matches')}
        </T>
      ) : null}
    </Sheet>
  )
}
