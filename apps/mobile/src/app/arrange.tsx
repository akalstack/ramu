import { useRef, useState } from 'react'
import { View, type ScrollViewInstance, type ViewInstance } from 'react-native'
import { isArchivedThread } from '@ramu/shared/archivedThreads'
import { showsHost } from '@ramu/shared/chat/threadRowFact'
import { useSay } from '../i18n'
import { useLatestStore, useStore } from '../runtime/store'
import { chatBoard } from '../runtime/chatBoards'
import { arrangeSections } from '../runtime/threadGroups'
import { saveThreadOrder } from '../runtime/threadSort'
import { space } from '../theme'
import { DragList, dropped, type DragScroller } from '../components/DragList'
import { Header, PageScrollView, Screen } from '../components/Screen'
import { ONE_HOST_KEY } from '../components/WorkThreads'
import { useInAppChat } from '../components/ChatsSection'
import { SectionLabel, T } from '../components/ui'

/** Drag chats and threads into one's own order, group by group. It lives with the threads, so the desktop shows it too. */
export default function ArrangeScreen() {
  const say = useSay()
  const store = useStore()
  const latest = useLatestStore()
  const { computers, selected } = store
  const merged = showsHost(computers.length) && store.drafts?.[ONE_HOST_KEY] !== '1'
  const inAppOn = useInAppChat()
  const sections = arrangeSections(
    store.chats.filter((chat) => !isArchivedThread(chat) && (merged || chat.computerId === selected)),
    {
      hostOf: (chat) => chat.computerId,
      hosts: merged ? computers.map((computer) => computer.id) : [selected],
      inAppOn,
      preferred: selected,
      threadsOf: (chat) => chatBoard(store.chats, chat.id).threads,
    },
  )
  // The list holds still while a row is being dragged.
  const [locked, setLocked] = useState(false)
  const scroll = useRef<ScrollViewInstance>(null)
  const view = useRef<ViewInstance>(null)
  const metrics = useRef({ offset: 0, top: 0, height: 0, content: 0 })
  const scroller = useRef<DragScroller>({
    offset: () => metrics.current.offset,
    scrollBy: (dy) => {
      const { offset, height, content } = metrics.current
      const y = Math.max(0, Math.min(content - height, offset + dy))
      metrics.current.offset = y
      scroll.current?.scrollTo({ y, animated: false })
    },
    edge: (screenY) => {
      const { top, height } = metrics.current
      return screenY < top + 64 ? -1 : screenY > top + height - 64 ? 1 : 0
    },
    lock: setLocked,
  })
  return (
    <Screen>
      <Header title={say('Arrange')} />
      <View
        ref={view}
        style={{ flex: 1 }}
        onLayout={() =>
          view.current?.measureInWindow((_x, y, _width, height) => {
            metrics.current.top = y
            metrics.current.height = height
          })
        }
      >
        <PageScrollView
          ref={scroll}
          scrollEnabled={!locked}
          scrollEventThrottle={16}
          onScroll={(event) => (metrics.current.offset = event.nativeEvent.contentOffset.y)}
          onContentSizeChange={(_width, height) => (metrics.current.content = height)}
          contentContainerStyle={{ paddingBottom: space.xl * 2 }}
        >
          <T tone="text2" style={{ paddingHorizontal: space.l, paddingTop: space.m }}>
            {say('Drag to set your order. New projects and threads appear at the top.')}
          </T>
          {sections.map((section) => (
            <View key={section.key}>
              <SectionLabel>{say(section.title)}</SectionLabel>
              <DragList
                items={section.items}
                scroller={scroller}
                onMove={(from, to) => saveThreadOrder(() => latest(), dropped(section.items, from, to))}
              />
            </View>
          ))}
        </PageScrollView>
      </View>
    </Screen>
  )
}
