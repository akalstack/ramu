import { useCallback, useRef, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import type { RamuChatInfo, RamuTopic, TopicFolder } from '@ramu/shared/types'
import { topicNeedsYou } from '@ramu/shared/needsYou'
import { threadStatus } from '@ramu/shared/chat/threadStatus'
import { isChannelTopic, listLayout } from '@ramu/shared/topicList'
import { ChevronRight, Layers, MessagesSquare, Plus, Server, Target } from '../icons'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { ago, useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { font, space, useTheme } from '../theme'
import { EVERYTHING } from '../runtime/ramuTopics'
import { HostChipButton, HostSheet } from './HostChip'
import { Header, HeaderButton, PageScrollView, Screen } from './Screen'
import { Card, CountBadge, Divider, Row, SectionLabel, T, ToneMark, tap, toneColor } from './ui'
import { NewTopicSheet, TopicSettingsSheet } from './TopicSheets'
import { closeTopicAsk } from './RamuChat'

/** The host announces no new topic to the phone, so the list is read again this often while it is on screen. */
const TOPIC_REFRESH_MS = 15_000

/**
 * Ramu's list on one host, as the desktop's: the main chat first, the person's own topics, New topic, each folder, then
 * Channels, the topics chat-app groups talk to. Each row says how its chat stands, with what waits on the person there;
 * tapping one opens that chat.
 */
export function RamuHome({ computerId }: { computerId: string }) {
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
  const [hostsOpen, setHostsOpen] = useState(false)
  const [creating, setCreating] = useState(false)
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
  const hostName = store.computers.find((pc) => pc.id === computerId)?.name
  const reachable = store.computers.filter((pc) => pc.status === 'online').length
  const counts = topicNeedsYou(needsYou, computerId)
  const open = (key: string) => {
    tap()
    router.push({ pathname: '/topic/[key]', params: { key } })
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
  const createTopic = async (title: string) => {
    const made = await store.invoke(computerId, 'ramuChat.topicCreate', { title })
    setTopics((was) => (was.some((entry) => entry.id === made.id) ? was : [...was, made]))
    setCreating(false)
    read()
    open(made.id)
  }
  const editing = topics.find((entry) => entry.id === editingId) ?? null
  return (
    <Screen>
      <Header
        back={false}
        align="left"
        title={say('Ramu')}
        {...(reachable > 1 && hostName ? { subtitle: hostName } : {})}
        right={
          <>
            {viewer || !online ? null : (
              <HeaderButton
                actionId="ramu-new-topic"
                icon={Plus}
                label={say('New topic')}
                systemIcon="plus"
                onPress={() => setCreating(true)}
              />
            )}
            {/* A host picker only when there is a choice, as on the desktop. */}
            {reachable <= 1 ? null : hostName ? (
              <HeaderButton
                actionId="ramu-choose-host"
                icon={Server}
                label={say('Choose host')}
                systemIcon="server.rack"
                onPress={() => setHostsOpen(true)}
              />
            ) : (
              <HostChipButton compact onOpen={() => setHostsOpen(true)} />
            )}
          </>
        }
      />
      <PageScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingTop: space.s, paddingBottom: space.xl * 3, gap: space.m }}
      >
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
                onPress={() => setCreating(true)}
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
      </PageScrollView>
      <HostSheet open={hostsOpen} onClose={() => setHostsOpen(false)} />
      <NewTopicSheet open={creating} onClose={() => setCreating(false)} onCreate={createTopic} />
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
    </Screen>
  )
}

function TopicGlyph({ channel }: { channel: boolean }) {
  const { c } = useTheme()
  const Glyph = channel ? MessagesSquare : Target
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
