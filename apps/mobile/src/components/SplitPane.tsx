import { useMemo, useState, type ReactNode } from 'react'
import { FlatList, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useRouter } from 'expo-router'
import { MessageSquarePlus, MessagesSquare, Plus, Search } from '../icons'
import { Nothing } from './NeedsYouParts'
import { translate } from '@ramu/shared/i18n'
import { space, useTheme } from '../theme'
import { useStore } from '../runtime/store'
import { type Chat } from '../runtime/types'
import { paneThreads, showsSplit } from '../runtime/splitLayout'
import { showInPlace } from '../runtime/navigation'
import { threadSortOf } from '../runtime/threadSort'
import { useSay, useT } from '../i18n'
import { ChatRow } from './ChatRow'
import { Button, IconButton, SectionLabel } from './ui'
import { DetailPane, ThreadOrigin, ThreadPicker } from './paneContext'
import { NeedsYouList } from './NeedsYouList'
import { ListPane } from './ListPane'
import { useNewWork } from './ChatsSection'

/**
 * An item on a wide window: the list it was picked from on the left, the item on the right. A narrower window shows
 * the item alone, as on a phone. The item keeps its place in the tree either way, so turning the device does not
 * reload it.
 */
export function ListSplit({ pane, children }: { pane: () => ReactNode; children: ReactNode }) {
  const { c } = useTheme()
  const window = useWindowDimensions()
  const split = showsSplit(window.width, window.height)
  return (
    <View style={{ flex: 1, flexDirection: 'row', backgroundColor: c.page }}>
      {split ? pane() : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <DetailPane value={split}>{children}</DetailPane>
      </View>
    </View>
  )
}

/**
 * A thread beside the list it was opened from: the thread list, or Needs you for a thread opened there. Picking
 * another thread swaps the right side in place, so moving between threads is one tap and the list keeps its scroll.
 */
export function ThreadSplit({ id, from, children }: { id: string; from?: string; children: ReactNode }) {
  const router = useRouter()
  const picker = useMemo(
    () => ({ openId: id, open: (next: string) => (next === id ? undefined : showInPlace(router, next)) }),
    [id, router],
  )
  return (
    <ListSplit
      pane={() => (
        <ThreadPicker value={picker}>
          {from === 'needs-you' ? (
            <ThreadOrigin value="needs-you">
              <NeedsYouList pane />
            </ThreadOrigin>
          ) : (
            <ThreadListPane openId={id} />
          )}
        </ThreadPicker>
      )}
    >
      {children}
    </ListSplit>
  )
}

const PAGE = 30

function ThreadListPane({ openId }: { openId: string }) {
  const t = useT()
  const say = useSay()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const store = useStore()
  const chats = store.chats
  const newWork = useNewWork(
    store.computers.map((computer) => computer.id),
    store.selected,
  )
  const [limit, setLimit] = useState(PAGE)
  const sort = threadSortOf(store.drafts)
  const list = useMemo(() => paneThreads(chats, openId, limit, sort), [chats, openId, limit, sort])
  type PaneRow =
    { key: string; kind: 'label'; text: string } | { key: string; kind: 'chat'; chat: Chat; first: boolean }
  const rows: PaneRow[] = [
    ...(list.pinned.length
      ? [
          { key: 'label:pinned', kind: 'label', text: translate(store.language, 'Pinned') } as const,
          ...list.pinned.map((chat, i) => ({ key: chat.id, kind: 'chat', chat, first: i === 0 }) as const),
        ]
      : []),
    ...(list.pinned.length && list.recent.length
      ? [{ key: 'label:recent', kind: 'label', text: translate(store.language, 'Recent threads') } as const]
      : []),
    ...list.recent.map((chat, i) => ({ key: chat.id, kind: 'chat', chat, first: i === 0 }) as const),
  ]
  return (
    <ListPane
      title={t.chats}
      right={
        <>
          <IconButton
            icon={Search}
            label={newWork.chats ? t.search : say('Search threads')}
            tone="text"
            onPress={() => router.push('/search')}
          />
          <IconButton
            icon={newWork.chats ? Plus : MessageSquarePlus}
            label={newWork.label}
            tone="text"
            onPress={newWork.press}
          />
          {newWork.sheet}
        </>
      }
    >
      <FlatList
        data={rows}
        keyExtractor={(row) => row.key}
        contentContainerStyle={{ paddingBottom: insets.bottom + space.l }}
        renderItem={({ item }) =>
          item.kind === 'label' ? <SectionLabel>{item.text}</SectionLabel> : <ChatRow chat={item.chat} />
        }
        ListEmptyComponent={<Nothing icon={MessagesSquare} title={say('No threads yet')} detail="" />}
        ListFooterComponent={
          list.more ? (
            <View style={{ padding: space.l, alignItems: 'flex-start' }}>
              <Button kind="ghost" title={say('Show more')} onPress={() => setLimit((n) => n + PAGE)} />
            </View>
          ) : undefined
        }
      />
    </ListPane>
  )
}
