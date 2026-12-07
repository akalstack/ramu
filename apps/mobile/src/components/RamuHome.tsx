import { useCallback, useRef, useState, type ReactNode } from 'react'
import { Platform, Pressable, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import type { RamuChatInfo, RamuTopic, TopicFolder } from '@ramu/shared/types'
import { topicNeedsYou } from '@ramu/shared/needsYou'
import { threadStatus } from '@ramu/shared/chat/threadStatus'
import { isChannelTopic, listLayout } from '@ramu/shared/topicList'
import { ChevronRight, Hash, Layers, MessagesSquare, Plus } from '../icons'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { ago, useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { font, space, useTheme } from '../theme'
import { EVERYTHING } from '../runtime/ramuTopics'
import {
  RAMU_HOSTS_OPEN_KEY,
  ramuChatRoute,
  ramuHostGroups,
  savedHostsOpen,
  withHostOpen,
  type RamuHostGroup,
} from '../runtime/ramuHosts'
import { Header, HeaderButton, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from './Screen'
import { TopFade } from './Glass'
import { Disclosure } from './Motion'
import { Card, ConnectionDot, CountBadge, Divider, Row, SectionLabel, T, ToneMark, tap, toneColor } from './ui'
import { NewTopicSheet, TopicSettingsSheet } from './TopicSheets'
import { closeTopicAsk } from './RamuChat'

/** The host announces no new topic to the phone, so the list is read again this often while it is on screen. */
const TOPIC_REFRESH_MS = 15_000

/**
 * Ramu's chats on every paired host, as the desktop lists them: each host's main chat, the person's own topics, New
 * topic, each folder, then Channels. With several hosts each has its own group under its name, the selected one first;
 * with one the list is drawn without a heading.
 */
export function RamuHome() {
  const say = useSay()
  const router = useRouter()
  const store = useStore()
  const needsYou = useBackgroundWork().needsYou
  const edge = useScrolledUnderBar(40)
  const [creatingOn, setCreatingOn] = useState<string | null>(null)
  const savedOpen = store.drafts[RAMU_HOSTS_OPEN_KEY]
  const groups = ramuHostGroups({
    computers: store.computers,
    selected: store.selected,
    needs: (id) => {
      const counts = topicNeedsYou(needsYou, id)
      return Object.values(counts.topics).reduce((sum, count) => sum + count, counts.main)
    },
    saved: savedHostsOpen(savedOpen),
  })
  const writable = (id: string) => store.isOnline(id) && store.computers.find((pc) => pc.id === id)?.access !== 'viewer'
  const lead = groups[0]
  const createTopic = async (title: string) => {
    if (!creatingOn) return
    const made = await store.invoke(creatingOn, 'ramuChat.topicCreate', { title })
    setCreatingOn(null)
    // The host's group reads its topics again once the list is back on screen.
    router.push(ramuChatRoute(made.id, creatingOn))
  }
  const toggle = (group: RamuHostGroup) => {
    tap()
    store.setDraft(RAMU_HOSTS_OPEN_KEY, withHostOpen(savedOpen, group.id, !group.open))
  }
  const grouped = groups.length > 1
  return (
    <Screen>
      <Header
        back={false}
        large
        scrollEdge
        collapsed={edge.scrolled}
        title={say('Chats')}
        right={
          lead && writable(lead.id) ? (
            <HeaderButton
              actionId="ramu-new-topic"
              icon={Plus}
              label={grouped ? say('New topic on {0}', { 0: lead.name }) : say('New topic')}
              systemIcon="plus"
              onPress={() => setCreatingOn(lead.id)}
            />
          ) : null
        }
      />
      <PageScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: space.xl * 3, gap: space.m }}
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
      >
        <LargeTitle>{say('Chats')}</LargeTitle>
        {groups.map((group) =>
          grouped ? (
            <View key={group.id}>
              <HostHeading group={group} onToggle={() => toggle(group)} />
              {group.open ? <HostChats computerId={group.id} onNewTopic={() => setCreatingOn(group.id)} /> : null}
            </View>
          ) : (
            <HostChats key={group.id} computerId={group.id} onNewTopic={() => setCreatingOn(group.id)} />
          ),
        )}
      </PageScrollView>
      {Platform.OS === 'ios' ? null : <TopFade visible={edge.scrolled} />}
      <NewTopicSheet open={creatingOn !== null} onClose={() => setCreatingOn(null)} onCreate={createTopic} />
    </Screen>
  )
}

/**
 * A host's name over its group, opening or closing it. A closed group still says how much waits on the person there;
 * a host that is not online is dimmed and cannot be opened, since there is nothing to read.
 */
function HostHeading({ group, onToggle }: { group: RamuHostGroup; onToggle: () => void }) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const status = store.computers.find((pc) => pc.id === group.id)?.status ?? 'offline'
  const waiting = !group.open && group.needs ? say('{0} need you', { 0: group.needs }) : ''
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[group.name, group.online ? waiting : say('Offline')].filter(Boolean).join(', ')}
      accessibilityState={{ expanded: group.open, disabled: !group.online }}
      disabled={!group.online}
      onPress={onToggle}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.s,
        minHeight: 44,
        paddingHorizontal: space.l,
        paddingTop: space.s,
        opacity: group.online ? 1 : 0.5,
        backgroundColor: pressed ? c.pressed : 'transparent',
      })}
    >
      <ConnectionDot status={status} />
      <T weight="600" numberOfLines={1} style={{ flexShrink: 1 }}>
        {group.name}
      </T>
      {group.online ? <Disclosure open={group.open} size={13} color={c.muted} /> : null}
      <View style={{ flex: 1 }} />
      {group.online ? (
        waiting ? (
          <CountBadge count={group.needs} />
        ) : null
      ) : (
        <T size={font.caption} tone="muted">
          {say('Offline')}
        </T>
      )}
    </Pressable>
  )
}

/** One host's chats: the main chat, the person's topics and New topic, each folder, then Channels. */
function HostChats({ computerId, onNewTopic }: { computerId: string; onNewTopic: () => void }) {
  const say = useSay()
  const { c } = useTheme()
  const router = useRouter()
  const store = useStore()
  const runtime = useRef(store)
  runtime.current = store
  const online = store.isOnline(computerId)
  const [main, setMain] = useState<RamuChatInfo | null>(null)
  const [topics, setTopics] = useState<RamuTopic[]>([])
  const [folders, setFolders] = useState<TopicFolder[]>([])
  const [editingId, setEditingId] = useState<string | null>(null)
  const needsYou = useBackgroundWork().needsYou
  const read = useCallback(() => {
    const host = runtime.current
    void host
      .invoke(computerId, 'ramuChat.topics')
      .then((list) => {
        setTopics(list)
        // Each chat's state comes with the host's threads, so the rows can say how each stands.
        return host.refresh(computerId, new Set(list.map((topic) => topic.taskId)))
      })
      .catch(() => {})
    void host
      .invoke(computerId, 'ramuChat.topicFolders')
      .then(setFolders)
      .catch(() => {})
    void host
      .invoke(computerId, 'ramuChat.get')
      .then((chat) => {
        setMain(chat)
        return host.refresh(computerId, new Set([chat.taskId]))
      })
      .catch(() => {})
  }, [computerId])
  useFocusEffect(
    useCallback(() => {
      if (!online) return undefined
      read()
      const timer = setInterval(read, TOPIC_REFRESH_MS)
      return () => clearInterval(timer)
    }, [online, read]),
  )
  const viewer = store.computers.find((pc) => pc.id === computerId)?.access === 'viewer'
  const counts = topicNeedsYou(needsYou, computerId)
  const open = (key: string) => {
    tap()
    router.push(ramuChatRoute(key, computerId))
  }
  /**
   * How a chat stands in one line: what it is doing or waiting on, else when it was last active. The line is always
   * there, so rows keep their height while the host loads.
   */
  const status = (taskId: string | undefined) => {
    const id = taskId ? store.resolveChat(computerId, taskId) : null
    const chat = id ? store.chats.find((entry) => entry.id === id) : undefined
    if (!chat) return online ? say('Loading…') : say('Offline')
    const state = threadStatus(chat, false)
    return state ? say(state.short) : ago(chat.lastActiveAt)
  }
  const layout = listLayout(topics, folders)
  const byId = new Map(topics.map((topic) => [topic.id, topic]))
  const topicRow = (id: string, index: number) => {
    const topic = byId.get(id)!
    return (
      <View key={id}>
        {index ? <Divider inset={space.l + 32 + space.m} /> : null}
        <ChatRow
          icon={
            topic.icon?.trim() ? <T size={16}>{topic.icon.trim()}</T> : <TopicGlyph channel={isChannelTopic(topic)} />
          }
          title={topic.title}
          status={status(topic.taskId)}
          badge={counts.topics[topic.id] ?? 0}
          onPress={() => open(topic.id)}
          {...(viewer
            ? {}
            : { onLongPress: () => setEditingId(topic.id), accessibilityHint: say('Touch and hold for its settings') })}
        />
      </View>
    )
  }
  const editing = topics.find((entry) => entry.id === editingId) ?? null
  return (
    <View style={{ gap: space.m }}>
      {!online ? (
        <T tone="muted" accessibilityRole="text" style={{ paddingHorizontal: space.xl }}>
          {say('Host is offline')}
        </T>
      ) : null}
      <Card style={{ marginHorizontal: space.l }}>
        <ChatRow
          icon={<Layers size={16} color={toneColor(c, 'muted')} />}
          title={say('Main chat')}
          status={status(main?.taskId)}
          badge={counts.main}
          onPress={() => open(EVERYTHING)}
        />
        {layout.top.map((id) => topicRow(id, 1))}
        {viewer || !online ? null : (
          <>
            <Divider inset={space.l + 32 + space.m} />
            <ChatRow
              icon={<Plus size={16} color={toneColor(c, 'muted')} />}
              title={say('New topic')}
              muted
              onPress={onNewTopic}
            />
          </>
        )}
      </Card>
      {layout.folders
        .filter((entry) => entry.topicIds.length)
        .map((entry) => (
          <View key={entry.id}>
            <SectionLabel>{folders.find((folder) => folder.id === entry.id)?.title ?? ''}</SectionLabel>
            <Card style={{ marginHorizontal: space.l }}>{entry.topicIds.map(topicRow)}</Card>
          </View>
        ))}
      {layout.channels.length ? (
        <View>
          <SectionLabel>{say('Channels')}</SectionLabel>
          <Card style={{ marginHorizontal: space.l }}>{layout.channels.map(topicRow)}</Card>
        </View>
      ) : null}
      <TopicSettingsSheet
        topic={editing}
        computerId={computerId}
        onClose={() => setEditingId(null)}
        onSaved={read}
        onCloseTopic={(topic) =>
          closeTopicAsk(say, () =>
            store.invoke(computerId, 'ramuChat.topicClose', topic.id).then(() => {
              setEditingId(null)
              read()
            }),
          )(topic)
        }
      />
    </View>
  )
}

function TopicGlyph({ channel }: { channel: boolean }) {
  const { c } = useTheme()
  const Glyph = channel ? MessagesSquare : Hash
  return <Glyph size={16} color={toneColor(c, 'muted')} />
}

/** One chat in Ramu's list: its mark, its name, how it stands, and what waits on the person there. */
function ChatRow({
  icon,
  title,
  status,
  badge = 0,
  muted,
  onPress,
  onLongPress,
  accessibilityHint,
}: {
  icon: ReactNode
  title: string
  status?: string
  badge?: number
  muted?: boolean
  onPress: () => void
  onLongPress?: () => void
  accessibilityHint?: string
}) {
  const { c } = useTheme()
  return (
    <Row
      onPress={onPress}
      {...(onLongPress ? { onLongPress } : {})}
      {...(accessibilityHint ? { accessibilityHint } : {})}
      accessibilityLabel={[title, status].filter(Boolean).join(', ')}
    >
      <ToneMark>{icon}</ToneMark>
      <View style={{ flex: 1, gap: 2 }}>
        <T numberOfLines={1} tone={muted ? 'muted' : undefined}>
          {title}
        </T>
        {status ? (
          <T size={font.caption} tone="muted" numberOfLines={1}>
            {status}
          </T>
        ) : null}
      </View>
      {badge ? <CountBadge count={badge} /> : null}
      {muted ? null : <ChevronRight size={16} color={c.muted} />}
    </Row>
  )
}
