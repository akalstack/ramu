import { useCallback, useRef, useState, type ReactNode } from 'react'
import { Platform, Pressable, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import type { RamuChatInfo, RamuTopic, TopicFolder } from '@ramu/shared/types'
import { topicNeedsYou } from '@ramu/shared/needsYou'
import { chatRowStatus, statusKind } from '@ramu/shared/chat/threadStatus'
import { isChannelTopic, listLayout } from '@ramu/shared/topicList'
import { Hash, MessagesSquare, Plus } from '../icons'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { ago, useSay } from '../i18n'
import { chatRowState } from '../runtime/chatRowState'
import { useMinute } from '../runtime/useMinute'
import { useStore } from '../runtime/store'
import { font, space, useTheme } from '../theme'
import { EVERYTHING } from '../runtime/ramuTopics'
import { ramuChatRoute, ramuHosts, type RamuHost } from '../runtime/ramuHosts'
import { Header, HeaderButton, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from './Screen'
import { TopFade } from './Glass'
import { ConnectionDot, Divider, SectionLabel, T, tap, toneColor } from './ui'
import { ListRow } from './ListRow'
import { RamuGlyph } from './AnimatedMark'
import { closeTopic, createTopic, TopicSettingsSheet } from './TopicSheets'

/** Where a row's hairline starts: under its text, past the avatar. */
const ROW_DIVIDER = space.l + 36 + space.m

/** The host announces no new topic to the phone, so the list is read again this often while it is on screen. */
const TOPIC_REFRESH_MS = 15_000

/**
 * Ramu's chats on every paired host, as the desktop lists them: each host's main chat, the person's own topics, New
 * topic, each folder, then Channels. Each host is a section under its name, with its online dot and how many chats it
 * has, the selected one first, so where each chat runs is always visible. With several hosts, tapping a heading shows
 * only that host's chats, and tapping it again shows every host.
 */
export function RamuHome() {
  const say = useSay()
  const router = useRouter()
  const store = useStore()
  const needsYou = useBackgroundWork().needsYou
  const edge = useScrolledUnderBar(40)
  const hosts = ramuHosts({
    computers: store.computers,
    selected: store.selected,
    needs: (id) => {
      const counts = topicNeedsYou(needsYou, id)
      return Object.values(counts.topics).reduce((sum, count) => sum + count, counts.main)
    },
  })
  const multi = hosts.length > 1
  const [only, setOnly] = useState<string | null>(null)
  const shown = hosts.filter((host) => !only || host.id === only)
  const writable = (id: string) => store.isOnline(id) && store.computers.find((pc) => pc.id === id)?.access !== 'viewer'
  const lead = hosts[0]
  /** + makes a topic at once and opens it with its details on the name. */
  const newTopic = (computerId: string) =>
    void createTopic(store, computerId).then((made) => {
      if (made) router.push(ramuChatRoute(made.id, computerId, true))
    })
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
              onPress={() => newTopic(lead.id)}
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
        {shown.map((host, index) => (
          <HostChats
            key={host.id}
            computerId={host.id}
            heading={host}
            first={index === 0}
            filter={
              multi
                ? {
                    on: only === host.id,
                    toggle: () => {
                      tap()
                      setOnly((current) => (current === host.id ? null : host.id))
                    },
                  }
                : undefined
            }
            onNewTopic={() => newTopic(host.id)}
          />
        ))}
      </PageScrollView>
      {Platform.OS === 'ios' ? null : <TopFade visible={edge.scrolled} />}
    </Screen>
  )
}

/**
 * A host's name over its chats: its connection dot, its name and how many chats it has. With several hosts it is a
 * button that shows only this host's chats, and again shows every host.
 */
function HostHeading({
  host,
  first,
  count,
  filter,
}: {
  host: RamuHost
  first: boolean
  count: number
  filter?: { on: boolean; toggle: () => void }
}) {
  const say = useSay()
  const store = useStore()
  const status = store.computers.find((pc) => pc.id === host.id)?.status ?? 'offline'
  const label = [
    host.name,
    host.online ? say('{0} chats', { 0: count }) : say('Offline'),
    host.online && host.needs ? say('{0} need you', { 0: host.needs }) : '',
  ]
    .filter(Boolean)
    .join(', ')
  return (
    <Pressable
      accessibilityRole={filter ? 'button' : 'header'}
      accessibilityLabel={label}
      accessibilityState={filter ? { selected: filter.on } : undefined}
      accessibilityHint={filter ? (filter.on ? say('Show all hosts') : say('Show only this host')) : undefined}
      disabled={!filter}
      onPress={filter?.toggle}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.s,
        paddingHorizontal: space.l,
        paddingTop: first ? space.s : space.l + space.s,
        paddingBottom: space.s,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <ConnectionDot status={status} size={7} />
      <T size={font.control} weight="500" tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
        {host.name}
      </T>
      {filter?.on ? (
        <T size={font.caption} tone="accent" numberOfLines={1}>
          {say('Show all hosts')}
        </T>
      ) : null}
      <View style={{ flex: 1 }} />
      <T size={font.control} tone="text3" style={{ fontVariant: ['tabular-nums'] }}>
        {host.online ? String(count) : say('Offline')}
      </T>
    </Pressable>
  )
}

/** One host's chats: the main chat, the person's topics and New topic, each folder, then Channels. */
function HostChats({
  computerId,
  heading,
  first,
  filter,
  onNewTopic,
}: {
  computerId: string
  /** The host's name over its chats. */
  heading: RamuHost
  first: boolean
  /** With several hosts, the heading shows only this host's chats. */
  filter?: { on: boolean; toggle: () => void }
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
  useMinute()
  /**
   * How a chat stands: its status glyph, a coloured state word with what it asks or runs, else its latest reply, and
   * when it was last active. The line is always there, so rows keep their height while the host loads.
   */
  const rowOf = (taskId: string | undefined) => {
    const id = taskId ? store.resolveChat(computerId, taskId) : null
    const chat = id ? store.chats.find((entry) => entry.id === id) : undefined
    if (!chat) return { word: online ? say('Loading…') : say('Offline') }
    const status = chatRowStatus(chat, chat.goalState)
    const state = chatRowState({
      status,
      glyph: status ? statusKind(status) : 'idle',
      request: chat.inputSummary?.requests[0],
      step: chat.step,
      reply: chat.lastReply ?? chat.preview,
    })
    return {
      badge: state.glyph === 'idle' ? undefined : state.glyph,
      word: state.word ? say(state.word, state.values) : undefined,
      wordTone: state.tone,
      reason: state.reason,
      meta: ago(chat.lastActiveAt),
    }
  }
  const layout = listLayout(topics, folders)
  const byId = new Map(topics.map((topic) => [topic.id, topic]))
  const editing = topics.find((entry) => entry.id === editingId) ?? null
  const mark = (Glyph: typeof Plus) => <Glyph size={18} color={toneColor(c, 'text2')} />
  const topicRow = (id: string, index: number) => {
    const topic = byId.get(id)!
    return (
      <View key={id}>
        {index ? <Divider inset={ROW_DIVIDER} /> : null}
        <ChatRow
          icon={topic.icon?.trim() || mark(isChannelTopic(topic) ? MessagesSquare : Hash)}
          title={topic.title}
          state={rowOf(topic.taskId)}
          waiting={counts.topics[topic.id] ?? 0}
          onPress={() => open(topic.id)}
          {...(viewer
            ? {}
            : { onLongPress: () => setEditingId(topic.id), accessibilityHint: say('Touch and hold for its settings') })}
        />
      </View>
    )
  }
  // Main chat, the topics, and New topic when it can be used.
  const count = 1 + topics.length
  return (
    <View>
      <HostHeading host={heading} first={first} count={count} {...(filter ? { filter } : {})} />
      <ChatRow
        icon={<RamuGlyph size={18} color={c.text} />}
        title={say('Main chat')}
        state={rowOf(main?.taskId)}
        waiting={counts.main}
        onPress={() => open(EVERYTHING)}
      />
      {layout.top.map((id) => topicRow(id, 1))}
      {viewer || !online ? null : (
        <>
          <Divider inset={ROW_DIVIDER} />
          <ChatRow icon={mark(Plus)} title={say('New topic')} onPress={onNewTopic} />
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
        onCloseTopic={closeTopic(store, say, computerId, () => {
          setEditingId(null)
          read()
        })}
      />
    </View>
  )
}

/** What a chat row says after its title, from `rowOf`. */
interface RowState {
  badge?: import('@ramu/shared/tokens').StatusKind
  word?: string
  wordTone?: 'run' | 'need' | 'bad'
  reason?: string
  meta?: string
}

/**
 * One chat in Ramu's list, the phone's one row: its emoji (or mark) with the status glyph on its corner, its name, the
 * state word and reason, and when it was last active. `waiting` counts what waits on the person there, for VoiceOver;
 * the glyph already shows it.
 */
function ChatRow({
  icon,
  title,
  state,
  waiting = 0,
  onPress,
  onLongPress,
  accessibilityHint,
}: {
  icon: ReactNode
  title: string
  state?: RowState
  waiting?: number
  onPress: () => void
  onLongPress?: () => void
  accessibilityHint?: string
}) {
  const say = useSay()
  return (
    <ListRow
      lead={icon}
      {...(state?.badge ? { badge: state.badge } : {})}
      title={title}
      {...(state?.word ? { word: state.word } : {})}
      {...(state?.wordTone ? { wordTone: state.wordTone } : {})}
      {...(state?.reason ? { reason: state.reason } : {})}
      {...(state?.meta ? { meta: state.meta } : {})}
      onPress={onPress}
      {...(onLongPress ? { onLongPress } : {})}
      {...(accessibilityHint ? { accessibilityHint } : {})}
      accessibilityLabel={[
        title,
        [state?.word, state?.reason].filter(Boolean).join(' '),
        waiting ? say('{0} need you', { 0: waiting }) : '',
        state?.meta,
      ]
        .filter(Boolean)
        .join(', ')}
    />
  )
}
