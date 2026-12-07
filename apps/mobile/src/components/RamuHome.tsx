import { useCallback, useRef, useState, type ReactNode } from 'react'
import { Platform, ScrollView, StyleSheet, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import type { RamuChatInfo, RamuTopic, TopicFolder } from '@ramu/shared/types'
import { topicNeedsYou } from '@ramu/shared/needsYou'
import { threadStatus } from '@ramu/shared/chat/threadStatus'
import { isChannelTopic, listLayout } from '@ramu/shared/topicList'
import { Hash, Layers, MessagesSquare, Network, Plus } from '../icons'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { ago, useSay, useT } from '../i18n'
import { useStore } from '../runtime/store'
import { font, space, useTheme } from '../theme'
import { EVERYTHING } from '../runtime/ramuTopics'
import { RAMU_HOSTS_VIEW_KEY, ramuChatRoute, ramuHostView, ramuHosts, type RamuHost } from '../runtime/ramuHosts'
import { Header, HeaderButton, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from './Screen'
import { TopFade } from './Glass'
import { Chip, ConnectionDot, CountBadge, Divider, ROW_INSET, Row, SectionLabel, T, tap, toneColor } from './ui'
import { NewTopicSheet, TopicSettingsSheet } from './TopicSheets'
import { closeTopicAsk } from './RamuChat'

/** The host announces no new topic to the phone, so the list is read again this often while it is on screen. */
const TOPIC_REFRESH_MS = 15_000

/**
 * Ramu's chats on every paired host, as the desktop lists them: each host's main chat, the person's own topics, New
 * topic, each folder, then Channels. With several hosts the chip row picks one, or All hosts lists each under its name,
 * the selected one first. Every host's list stays loaded and is read again in the background, so a pick shows its
 * chats at once.
 */
export function RamuHome() {
  const say = useSay()
  const t = useT()
  const router = useRouter()
  const store = useStore()
  const needsYou = useBackgroundWork().needsYou
  const edge = useScrolledUnderBar(40)
  const [creatingOn, setCreatingOn] = useState<string | null>(null)
  const hosts = ramuHosts({
    computers: store.computers,
    selected: store.selected,
    needs: (id) => {
      const counts = topicNeedsYou(needsYou, id)
      return Object.values(counts.topics).reduce((sum, count) => sum + count, counts.main)
    },
  })
  const view = ramuHostView(store.drafts[RAMU_HOSTS_VIEW_KEY], hosts)
  const multi = hosts.length > 1
  const shown = view ? hosts.filter((host) => host.id === view) : hosts
  // The chips keep pairing order, so a host's chip stays where the person tapped it.
  const chips = store.computers.flatMap((pc) => hosts.filter((host) => host.id === pc.id))
  const writable = (id: string) => store.isOnline(id) && store.computers.find((pc) => pc.id === id)?.access !== 'viewer'
  const lead = shown[0]
  const createTopic = async (title: string) => {
    if (!creatingOn) return
    const made = await store.invoke(creatingOn, 'ramuChat.topicCreate', { title })
    setCreatingOn(null)
    // The host's list reads its topics again once it is back on screen.
    router.push(ramuChatRoute(made.id, creatingOn))
  }
  // As the host chip does on the other tabs, picking a host here also makes it the selected one.
  const pick = (id: string | null) => {
    if (id) store.select(id)
    store.setDraft(RAMU_HOSTS_VIEW_KEY, id ?? 'all')
  }
  return (
    <Screen>
      <Header
        back={false}
        large
        scrollEdge
        collapsed={edge.scrolled}
        title={say('Chat')}
        right={
          lead && writable(lead.id) ? (
            <HeaderButton
              actionId="ramu-new-topic"
              icon={Plus}
              label={multi ? say('New topic on {0}', { 0: lead.name }) : say('New topic')}
              systemIcon="plus"
              onPress={() => setCreatingOn(lead.id)}
            />
          ) : null
        }
      />
      <PageScrollView
        fullWidth
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: space.xl * 3 }}
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
      >
        <LargeTitle>{say('Chat')}</LargeTitle>
        {multi ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0 }}
            contentContainerStyle={{ paddingHorizontal: space.l, paddingVertical: space.m, gap: space.s }}
          >
            <Chip label={t.allHosts} icon={Network} selected={!view} onPress={() => pick(null)} />
            {chips.map((host) => (
              <Chip
                key={host.id}
                label={host.name}
                status={store.computers.find((pc) => pc.id === host.id)?.status}
                badge={host.needs}
                maxLabelWidth={150}
                accessibilityLabel={[host.name, host.online ? '' : say('Offline')].filter(Boolean).join(', ')}
                selected={view === host.id}
                onPress={() => pick(host.id)}
              />
            ))}
          </ScrollView>
        ) : null}
        {/* Every host stays mounted, hidden when another is picked, so switching never waits on a host. */}
        {hosts.map((host) => {
          const visible = shown.includes(host)
          return (
            <View key={host.id} style={visible ? undefined : { display: 'none' }}>
              <HostChats
                computerId={host.id}
                heading={multi && !view ? host : null}
                first={host === shown[0]}
                onNewTopic={() => setCreatingOn(host.id)}
              />
            </View>
          )
        })}
      </PageScrollView>
      {Platform.OS === 'ios' ? null : <TopFade visible={edge.scrolled} />}
      <NewTopicSheet open={creatingOn !== null} onClose={() => setCreatingOn(null)} onCreate={createTopic} />
    </Screen>
  )
}

/** A host's name over its chats when every host is listed, with its connection and whether it can be read. */
function HostHeading({ host, first }: { host: RamuHost; first: boolean }) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const status = store.computers.find((pc) => pc.id === host.id)?.status ?? 'offline'
  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={[host.name, host.online ? '' : say('Offline')].filter(Boolean).join(', ')}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.s,
        paddingHorizontal: space.l,
        paddingTop: first ? space.s : space.l,
        paddingBottom: space.xs,
        marginTop: first ? 0 : space.s,
        borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
        borderTopColor: c.line,
      }}
    >
      <ConnectionDot status={status} />
      <T weight="600" numberOfLines={1} style={{ flex: 1 }}>
        {host.name}
      </T>
      {host.online ? null : (
        <T size={font.caption} tone="muted">
          {say('Offline')}
        </T>
      )}
    </View>
  )
}

/** One host's chats: the main chat, the person's topics and New topic, each folder, then Channels. */
function HostChats({
  computerId,
  heading,
  first,
  onNewTopic,
}: {
  computerId: string
  /** The host's name over its chats, when every host is listed. */
  heading: RamuHost | null
  first: boolean
  onNewTopic: () => void
}) {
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
  const editing = topics.find((entry) => entry.id === editingId) ?? null
  const mark = (Glyph: typeof Plus) => <Glyph size={16} color={toneColor(c, 'muted')} />
  const topicRow = (id: string, index: number) => {
    const topic = byId.get(id)!
    return (
      <View key={id}>
        {index ? <Divider inset={ROW_INSET} /> : null}
        <ChatRow
          icon={
            topic.icon?.trim() ? (
              <T size={15}>{topic.icon.trim()}</T>
            ) : (
              mark(isChannelTopic(topic) ? MessagesSquare : Hash)
            )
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
  return (
    <View>
      {heading ? <HostHeading host={heading} first={first} /> : null}
      {!online && !heading ? (
        <T tone="muted" accessibilityRole="text" style={{ paddingHorizontal: space.l, paddingVertical: space.s }}>
          {say('Host is offline')}
        </T>
      ) : null}
      <ChatRow
        icon={mark(Layers)}
        title={say('Main chat')}
        status={status(main?.taskId)}
        badge={counts.main}
        onPress={() => open(EVERYTHING)}
      />
      {layout.top.map((id) => topicRow(id, 1))}
      {viewer || !online ? null : (
        <>
          <Divider inset={ROW_INSET} />
          <ChatRow icon={mark(Plus)} title={say('New topic')} muted onPress={onNewTopic} />
        </>
      )}
      {layout.folders
        .filter((entry) => entry.topicIds.length)
        .map((entry) => (
          <View key={entry.id}>
            <SectionLabel>{folders.find((folder) => folder.id === entry.id)?.title ?? ''}</SectionLabel>
            {entry.topicIds.map(topicRow)}
          </View>
        ))}
      {layout.channels.length ? (
        <View>
          <SectionLabel>{say('Channels')}</SectionLabel>
          {layout.channels.map(topicRow)}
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

/** One chat in Ramu's list, as a full-width row like every other list: its mark, its name, how it stands, and what waits on the person there. */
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
  return (
    <Row
      onPress={onPress}
      {...(onLongPress ? { onLongPress } : {})}
      {...(accessibilityHint ? { accessibilityHint } : {})}
      accessibilityLabel={[title, status].filter(Boolean).join(', ')}
    >
      <View style={{ width: 16, alignItems: 'center' }}>{icon}</View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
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
    </Row>
  )
}
