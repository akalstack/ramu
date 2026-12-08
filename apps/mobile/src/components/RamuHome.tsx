import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Platform, Pressable, View, type ScrollViewInstance } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import type { RamuChatInfo, RamuTopic, TopicFolder } from '@ramu/shared/types'
import { topicNeedsYou } from '@ramu/shared/needsYou'
import { chatRowStatus, statusKind } from '@ramu/shared/chat/threadStatus'
import { isChannelTopic, listLayout } from '@ramu/shared/topicList'
import { ChevronDown, Hash, MessagesSquare, Plus } from '../icons'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { ago, useSay } from '../i18n'
import { chatRowState } from '../runtime/chatRowState'
import { useMinute } from '../runtime/useMinute'
import { useStore } from '../runtime/store'
import { font, space, useTheme } from '../theme'
import { EVERYTHING } from '../runtime/ramuTopics'
import { ramuChatRoute, ramuHosts, type RamuHost } from '../runtime/ramuHosts'
import { Header, HeaderButton, PageScrollView, Screen, useScrolledUnderBar } from './Screen'
import { TopFade } from './Glass'
import { ConnectionDot, CountBadge, Divider, SectionLabel, Sheet, T, toneColor } from './ui'
import { SheetGroup, SheetOption } from './SheetOptions'
import { ListRow } from './ListRow'
import { RamuGlyph } from './AnimatedMark'
import { closeTopic, createTopic, TopicSettingsSheet } from './TopicSheets'

/** Where a row's hairline starts: under its text, past the avatar. */
const ROW_DIVIDER = space.l + 36 + space.m

/** The host announces no new topic to the phone, so the list is read again this often while it is on screen. */
const TOPIC_REFRESH_MS = 15_000

/**
 * What each host last showed, so switching back to it, or returning to the tab, draws its chats at once while they are
 * read again rather than starting empty and growing as they load.
 */
const hostCache = new Map<string, { main: RamuChatInfo | null; topics: RamuTopic[]; folders: TopicFolder[] }>()
/** How far down each host's list was scrolled, so switching hosts returns to where the person was. */
const hostScroll = new Map<string, number>()

/**
 * Ramu's chats on one paired host, as the desktop lists them: the main chat, the person's own topics, New topic, each
 * folder, then Channels. The bar's title is the host switcher: the selected host's name with its online dot, and a sheet
 * listing every host with what waits on the person there. Only the selected host's chats are listed below it.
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
  const [choosing, setChoosing] = useState(false)
  const scroll = useRef<ScrollViewInstance>(null)
  const writable = (id: string) => store.isOnline(id) && store.computers.find((pc) => pc.id === id)?.access !== 'viewer'
  const lead = hosts[0]
  const leadId = lead?.id
  // Back to where this host's list was left, once its cached rows are drawn.
  useLayoutEffect(() => {
    if (leadId) scroll.current?.scrollTo({ y: hostScroll.get(leadId) ?? 0, animated: false })
  }, [leadId])
  /** + makes a topic at once and opens it with its details on the name. */
  const newTopic = (computerId: string) =>
    void createTopic(store, computerId).then((made) => {
      if (made) router.push(ramuChatRoute(made.id, computerId, true))
    })
  return (
    <Screen>
      <Header
        back={false}
        scrollEdge
        scrolled={edge.scrolled}
        left={lead ? <HostSwitcher host={lead} hosts={hosts} onPress={() => setChoosing(true)} /> : undefined}
        title={lead ? undefined : say('Chat')}
        right={
          lead && writable(lead.id) ? (
            <HeaderButton
              actionId="ramu-new-topic"
              icon={Plus}
              label={say('New topic')}
              systemIcon="plus"
              onPress={() => newTopic(lead.id)}
            />
          ) : null
        }
      />
      <PageScrollView
        ref={scroll}
        fullWidth
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: space.xl * 3 }}
        onScroll={(event) => {
          edge.onScroll(event)
          if (leadId) hostScroll.set(leadId, event.nativeEvent.contentOffset.y)
        }}
        scrollEventThrottle={16}
      >
        {lead ? <HostChats key={lead.id} computerId={lead.id} onNewTopic={() => newTopic(lead.id)} /> : null}
      </PageScrollView>
      {Platform.OS === 'ios' ? null : <TopFade visible={edge.scrolled} />}
      <Sheet open={choosing} onClose={() => setChoosing(false)} title={say('Switch host')}>
        <SheetGroup>
          {hosts.map((host) => (
            <SheetOption
              key={host.id}
              title={host.name}
              help={host.online ? undefined : say('Offline')}
              selected={host.id === leadId}
              trailing={<HostMark id={host.id} needs={host.online ? host.needs : 0} />}
              onPress={() => {
                setChoosing(false)
                if (host.id !== store.selected) store.select(host.id)
              }}
            />
          ))}
        </SheetGroup>
      </Sheet>
    </Screen>
  )
}

/** A host's online dot, and how many chats there wait on the person. */
function HostMark({ id, needs }: { id: string; needs: number }) {
  const store = useStore()
  const status = store.computers.find((pc) => pc.id === id)?.status ?? 'offline'
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
      {needs ? <CountBadge count={needs} /> : null}
      <ConnectionDot status={status} size={7} />
    </View>
  )
}

/**
 * The bar's title: the selected host's online dot, its name and a chevron, then what waits on the person on the other
 * hosts. Tapping it lists every host.
 */
function HostSwitcher({ host, hosts, onPress }: { host: RamuHost; hosts: RamuHost[]; onPress: () => void }) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const status = store.computers.find((pc) => pc.id === host.id)?.status ?? 'offline'
  const elsewhere = hosts.filter((other) => other.id !== host.id && other.online && other.needs)
  const waiting = elsewhere.reduce((sum, other) => sum + other.needs, 0)
  const away =
    elsewhere.length === 1
      ? say('{0} on {1}', { 0: waiting, 1: elsewhere[0]!.name })
      : waiting
        ? say('{0} need you', { 0: waiting })
        : ''
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[host.name, host.online ? '' : say('Offline'), away].filter(Boolean).join(', ')}
      accessibilityHint={say('Switch host')}
      hitSlop={{ top: 8, bottom: 8 }}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        minHeight: 36,
        maxWidth: 280,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <ConnectionDot status={status} size={7} />
      <T size={font.heading} weight="600" numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ flexShrink: 1 }}>
        {host.name}
      </T>
      <ChevronDown size={14} color={toneColor(c, 'text2')} strokeWidth={2.2} />
      {away ? (
        <T size={font.control} weight="600" tone="need" numberOfLines={1} maxFontSizeMultiplier={1.3}>
          {'· ' + away}
        </T>
      ) : null}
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
  const cached = hostCache.get(computerId)
  const [main, setMain] = useState<RamuChatInfo | null>(cached?.main ?? null)
  const [topics, setTopics] = useState<RamuTopic[]>(cached?.topics ?? [])
  const [folders, setFolders] = useState<TopicFolder[]>(cached?.folders ?? [])
  const [editingId, setEditingId] = useState<string | null>(null)
  const needsYou = useBackgroundWork().needsYou
  const read = useCallback(() => {
    const host = runtime.current
    void host
      .invoke(computerId, 'ramuChat.topics')
      .then((list) => {
        remember(computerId, { topics: list })
        setTopics(list)
        // Each chat's state comes with the host's threads, so the rows can say how each stands.
        return host.refresh(computerId, new Set(list.map((topic) => topic.taskId)))
      })
      .catch(() => {})
    void host
      .invoke(computerId, 'ramuChat.topicFolders')
      .then((list) => {
        remember(computerId, { folders: list })
        setFolders(list)
      })
      .catch(() => {})
    void host
      .invoke(computerId, 'ramuChat.get')
      .then((chat) => {
        remember(computerId, { main: chat })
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
  return (
    <View style={{ paddingTop: space.s }}>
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

/** Keeps what a host last showed for its next drawing. */
function remember(
  computerId: string,
  part: Partial<{ main: RamuChatInfo | null; topics: RamuTopic[]; folders: TopicFolder[] }>,
) {
  hostCache.set(computerId, { main: null, topics: [], folders: [], ...hostCache.get(computerId), ...part })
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
