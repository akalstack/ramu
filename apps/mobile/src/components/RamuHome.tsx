import { useCallback, useRef, useState, type ReactNode } from 'react'
import { Platform, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import type { RamuChatInfo, RamuTopic, TopicFolder } from '@ramu/shared/types'
import { topicNeedsYou } from '@ramu/shared/needsYou'
import { shortHostName } from '@ramu/shared/hostLabel'
import { chatRowStatus, statusKind } from '@ramu/shared/chat/threadStatus'
import { isChannelTopic } from '@ramu/shared/topicList'
import { Hash, MessagesSquare, Plus } from '../icons'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { ago, useSay } from '../i18n'
import { chatRowState } from '../runtime/chatRowState'
import { useMinute } from '../runtime/useMinute'
import { useStore } from '../runtime/store'
import { space, useTheme } from '../theme'
import { EVERYTHING } from '../runtime/ramuTopics'
import { ramuChatRoute, ramuHosts, ramuListSections, type RamuListRow } from '../runtime/ramuHosts'
import { Header, HeaderButton, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from './Screen'
import { TopFade } from './Glass'
import { Divider, SectionLabel, toneColor } from './ui'
import { ListRow } from './ListRow'
import { RamuGlyph } from './AnimatedMark'
import { closeTopic, TopicSettingsSheet } from './TopicSheets'
import { MainChatSheet } from './MainChatSheet'

/** Where a row's hairline starts: under its text, past the avatar. */
const ROW_DIVIDER = space.l + 36 + space.m

/** The host announces no new topic to the phone, so the list is read again this often while it is on screen. */
const TOPIC_REFRESH_MS = 15_000

/** What a host's list last read, kept so returning to the tab draws every host's chats at once while they are read again. */
interface HostList {
  main: RamuChatInfo | null
  topics: RamuTopic[]
  folders: TopicFolder[]
}
const hostCache = new Map<string, HostList>()
const EMPTY: HostList = { main: null, topics: [], folders: [] }

/**
 * Ramu's chats on every paired host in one list, as the desktop lists them, with no host to switch: this host's main
 * chat (Ramu), its topics and New topic, then each other host's main chat under its name and its topics; folders, then
 * Channels, follow. With more than one host each row ends with its host's name, and tapping a row opens that chat on its
 * host. What waits on the person shows on each row's mark.
 */
export function RamuHome() {
  const say = useSay()
  const { c } = useTheme()
  const router = useRouter()
  const store = useStore()
  const needsYou = useBackgroundWork().needsYou
  const edge = useScrolledUnderBar(40)
  const hosts = ramuHosts({ computers: store.computers, selected: store.selected, needs: () => 0 })
  const multi = hosts.length > 1
  const lists = useHostLists(hosts.map((host) => host.id).join(' '))
  const [editing, setEditing] = useState<{ host: string; id: string } | null>(null)
  const [mainChat, setMainChat] = useState<{ computerId: string; taskId: string; name?: string } | null>(null)
  const writable = (id: string) => store.isOnline(id) && store.computers.find((pc) => pc.id === id)?.access !== 'viewer'
  const lead = hosts[0]
  /** + opens a draft: the topic is made only when its first message is sent. */
  const newTopic = (computerId: string) => router.push({ pathname: '/topic-draft', params: { host: computerId } })
  useMinute()
  const sections = ramuListSections(
    hosts.map((host) => ({ host: host.id, ...(lists.get(host.id) ?? EMPTY) })),
    !!lead && writable(lead.id),
  )
  const hostName = (id: string) => hosts.find((host) => host.id === id)?.name ?? ''
  /**
   * How a chat stands: its status glyph, a coloured state word with what it asks or runs, else its latest reply, and
   * when it was last active. The line is always there, so rows keep their height while the host loads.
   */
  const rowOf = (computerId: string, taskId: string | undefined): RowState => {
    const online = store.isOnline(computerId)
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
  const mark = (Glyph: typeof Plus) => <Glyph size={18} color={toneColor(c, 'text2')} />
  const viewer = (id: string) => store.computers.find((pc) => pc.id === id)?.access === 'viewer'
  const row = (entry: RamuListRow, index: number) => {
    const key = entry.kind === 'topic' ? `${entry.host}:${entry.id}` : `${entry.host}:${entry.kind}`
    const divider = index ? <Divider inset={ROW_DIVIDER} /> : null
    const end = multi ? shortHostName(hostName(entry.host)) : undefined
    const counts = topicNeedsYou(needsYou, entry.host)
    if (entry.kind === 'new')
      return (
        <View key={key}>
          {divider}
          <ChatRow icon={mark(Plus)} title={say('New topic')} onPress={() => newTopic(entry.host)} />
        </View>
      )
    if (entry.kind === 'main') {
      const own = entry.host === lead?.id
      const main = lists.get(entry.host)?.main
      return (
        <View key={key}>
          {divider}
          <ChatRow
            icon={<RamuGlyph size={18} color={c.text} />}
            // Another host's main chat goes by its host's name, which says where it is.
            title={own ? main?.name || say('Main chat') : hostName(entry.host)}
            state={rowOf(entry.host, main?.taskId)}
            waiting={counts.main}
            {...(own && end ? { end } : {})}
            onPress={() => router.push(ramuChatRoute(EVERYTHING, entry.host))}
            {...(own && main
              ? {
                  onLongPress: () =>
                    setMainChat({
                      computerId: entry.host,
                      taskId: main.taskId,
                      ...(main.name ? { name: main.name } : {}),
                    }),
                  accessibilityHint: say('Touch and hold for its settings'),
                }
              : {})}
          />
        </View>
      )
    }
    const topic = lists.get(entry.host)?.topics.find((known) => known.id === entry.id)
    if (!topic) return null
    return (
      <View key={key}>
        {divider}
        <ChatRow
          icon={topic.icon?.trim() || mark(isChannelTopic(topic) ? MessagesSquare : Hash)}
          title={topic.title}
          state={rowOf(entry.host, topic.taskId)}
          waiting={counts.topics[topic.id] ?? 0}
          {...(end ? { end } : {})}
          onPress={() => router.push(ramuChatRoute(topic.id, entry.host))}
          {...(viewer(entry.host)
            ? {}
            : {
                onLongPress: () => setEditing({ host: entry.host, id: topic.id }),
                accessibilityHint: say('Touch and hold for its settings'),
              })}
        />
      </View>
    )
  }
  const editingTopic = editing
    ? (lists.get(editing.host)?.topics.find((topic) => topic.id === editing.id) ?? null)
    : null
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
              label={say('New topic')}
              systemIcon="plus"
              onPress={() => newTopic(lead.id)}
            />
          ) : null
        }
      />
      <PageScrollView
        ref={edge.ref}
        fullWidth
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: space.xl * 3 }}
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
      >
        <LargeTitle>{say('Chat')}</LargeTitle>
        <View>{sections.top.map(row)}</View>
        {sections.folders.map((folder) => (
          <View key={`${folder.host}:${folder.id}`}>
            <SectionLabel>{folder.title}</SectionLabel>
            {folder.rows.map(row)}
          </View>
        ))}
        {sections.channels.length ? (
          <View>
            <SectionLabel>{say('Channels')}</SectionLabel>
            {sections.channels.map(row)}
          </View>
        ) : null}
      </PageScrollView>
      {Platform.OS === 'ios' ? null : <TopFade visible={edge.scrolled} />}
      <MainChatSheet chat={mainChat} onClose={() => setMainChat(null)} onSaved={lists.read} />
      <TopicSettingsSheet
        topic={editingTopic}
        computerId={editing?.host ?? lead?.id ?? ''}
        onClose={() => setEditing(null)}
        onSaved={lists.read}
        onCloseTopic={closeTopic(store, say, editing?.host ?? lead?.id ?? '', () => {
          setEditing(null)
          lists.read()
        })}
      />
    </Screen>
  )
}

/**
 * Every paired host's main chat, topics and folders, read while the tab is on screen and again every
 * `TOPIC_REFRESH_MS`, since a host announces no new topic to the phone. Each host starts from what it last showed.
 * `ids` is the hosts' ids joined by spaces, so the reads restart only when the hosts change.
 */
function useHostLists(ids: string) {
  const store = useStore()
  const runtime = useRef(store)
  runtime.current = store
  const [, setVersion] = useState(0)
  const read = useCallback(() => {
    const host = runtime.current
    for (const computerId of ids.split(' ').filter(Boolean)) {
      if (!host.isOnline(computerId)) continue
      const keep = (part: Partial<HostList>) => {
        hostCache.set(computerId, { ...EMPTY, ...hostCache.get(computerId), ...part })
        setVersion((n) => n + 1)
      }
      void host
        .invoke(computerId, 'ramuChat.topics')
        .then((topics) => {
          keep({ topics })
          // Each chat's state comes with the host's threads, so the rows can say how each stands.
          return host.refresh(computerId, new Set(topics.map((topic) => topic.taskId)))
        })
        .catch(() => {})
      void host
        .invoke(computerId, 'ramuChat.topicFolders')
        .then((folders) => keep({ folders }))
        .catch(() => {})
      void host
        .invoke(computerId, 'ramuChat.get')
        .then((main) => {
          keep({ main })
          return host.refresh(computerId, new Set([main.taskId]))
        })
        .catch(() => {})
    }
  }, [ids])
  // A host coming online is read at once, not at the next refresh.
  const online = store.computers
    .filter((pc) => ids.split(' ').includes(pc.id) && pc.status === 'online')
    .map((pc) => pc.id)
    .join(' ')
  useFocusEffect(
    useCallback(() => {
      if (!online) return undefined
      read()
      const timer = setInterval(read, TOPIC_REFRESH_MS)
      return () => clearInterval(timer)
    }, [online, read]),
  )
  return { get: (id: string) => hostCache.get(id), read }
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
  end,
  onPress,
  onLongPress,
  accessibilityHint,
}: {
  icon: ReactNode
  title: string
  state?: RowState
  waiting?: number
  /** The host's name, ending the row when the list spans several hosts. */
  end?: string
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
      {...(end ? { end } : {})}
      onPress={onPress}
      {...(onLongPress ? { onLongPress } : {})}
      {...(accessibilityHint ? { accessibilityHint } : {})}
      accessibilityLabel={[
        title,
        [state?.word, state?.reason].filter(Boolean).join(' '),
        waiting ? say('{0} need you', { 0: waiting }) : '',
        state?.meta,
        end ? say('On {0}', { 0: end }) : '',
      ]
        .filter(Boolean)
        .join(', ')}
    />
  )
}
