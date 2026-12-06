import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Pressable, ScrollView, View } from 'react-native'
import { useFocusEffect } from 'expo-router'
import type { ChoreStep, RamuChatInfo, RamuTopic } from '@ramu/shared/types'
import { topicNeedsYou } from '@ramu/shared/needsYou'
import { Archive, Server, Undo2 } from '../icons'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { ago, useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, space, useTheme } from '../theme'
import { ChatView } from '../app/chat/[id]/index'
import { HostChipButton, HostSheet } from './HostChip'
import { HomeLive } from './HomeLive'
import { HomeDecision } from './HomeDecision'
import { Header, HeaderButton, Screen } from './Screen'
import { Segmented, T, tap } from './ui'

/** Undo offers the newest few steps; older ones stay recoverable from the Ramu folder's trash. */
const RECENT_STEPS = 3
/** The host does not announce new chore steps, so one the chat just took shows within a few seconds. */
const STEPS_REFRESH_MS = 5_000
/** The host announces no new topic to the phone, so the tabs are read again this often while Ramu is on screen. */
const TOPIC_REFRESH_MS = 15_000
const CHAT_RETRY_MS = 5_000
const MAIN_TAB = 'ramu'

/**
 * Ramu's chat on one host, as the desktop's Ramu page: the host makes it on first ask (and again if it was deleted), and
 * it is a thread like any other, drawn by the thread screen with Ramu's header and what is running and chore steps
 * above its message box.
 */
export function RamuChat({ computerId }: { computerId: string }) {
  const say = useSay()
  const store = useStore()
  const runtime = useRef(store)
  runtime.current = store
  const online = store.isOnline(computerId)
  const [info, setInfo] = useState<RamuChatInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [hostsOpen, setHostsOpen] = useState(false)
  const [topics, setTopics] = useState<RamuTopic[]>([])
  const [topicId, setTopicId] = useState<string | null>(null)
  const needsYou = useBackgroundWork().needsYou
  const readTopics = useCallback(
    () =>
      runtime.current
        .invoke(computerId, 'ramuChat.topics')
        .then(setTopics)
        .catch(() => {}),
    [computerId],
  )
  useFocusEffect(
    useCallback(() => {
      if (!online) return undefined
      void readTopics()
      const timer = setInterval(() => void readTopics(), TOPIC_REFRESH_MS)
      return () => clearInterval(timer)
    }, [online, readTopics]),
  )
  const topic = topics.find((entry) => entry.id === topicId) ?? null
  // A topic's chat streams in with the host's threads once it is read, like the main chat.
  useEffect(() => {
    if (topic) void runtime.current.refresh(computerId, new Set([topic.taskId])).catch(() => {})
  }, [computerId, topic])
  // The chat is read once the host answers; its thread then streams in with the host's other threads.
  const take = useCallback(
    (chat: RamuChatInfo) =>
      runtime.current
        .refresh(computerId, new Set([chat.taskId]))
        .catch(() => {})
        .then(() => setInfo(chat)),
    [computerId],
  )
  useEffect(() => {
    if (!online) return
    let alive = true
    void runtime.current
      .invoke(computerId, 'ramuChat.get')
      .then((chat) => (alive ? take(chat) : undefined))
      .catch((reason: unknown) => alive && setError(reason instanceof Error ? reason.message : String(reason)))
    return () => {
      alive = false
    }
  }, [computerId, online, take])
  const viewer = store.computers.find((pc) => pc.id === computerId)?.access === 'viewer'
  const hostName = store.computers.find((pc) => pc.id === computerId)?.name
  const closeTopic = (open: RamuTopic) => {
    tap()
    Alert.alert(
      say('Close {title}?', { title: open.title }),
      say('Its threads keep running; the main chat gets a summary.'),
      [
        { text: say('Cancel'), style: 'cancel' },
        {
          text: say('Close topic'),
          style: 'destructive',
          onPress: () =>
            void store
              .invoke(computerId, 'ramuChat.topicClose', open.id)
              .then(() => {
                setTopicId(null)
                return readTopics()
              })
              .catch((reason: unknown) => showError(reason instanceof Error ? reason.message : String(reason))),
        },
      ],
    )
  }
  const reachable = store.computers.filter((pc) => pc.status === 'online').length
  const right = (
    <>
      {topic && !viewer ? (
        <HeaderButton
          actionId="ramu-close-topic"
          icon={Archive}
          label={say('Close topic')}
          systemIcon="archivebox"
          onPress={() => closeTopic(topic)}
        />
      ) : null}
      {/* A host picker only when there is a choice, as on the desktop. With topic tabs the title already names the host,
          so the picker is a button rather than a second name. */}
      {reachable <= 1 ? null : topics.length && hostName ? (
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
  )
  const counts = topicNeedsYou(needsYou, computerId)
  // Ramu · <topic> · <topic>, with what needs you from each; nothing shows while there are no topics.
  const tabs = topics.length ? (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ paddingHorizontal: space.l }}
    >
      <Segmented<string>
        small
        value={topic?.id ?? MAIN_TAB}
        onChange={(key) => {
          tap()
          setTopicId(key === MAIN_TAB ? null : key)
        }}
        options={[
          { key: MAIN_TAB, label: say('Ramu'), count: counts.main },
          ...topics.map((entry) => ({ key: entry.id, label: entry.title, count: counts.topics[entry.id] ?? 0 })),
        ]}
      />
    </ScrollView>
  ) : null
  const shownTask = topic?.taskId ?? info?.taskId
  const id = info && shownTask ? store.resolveChat(computerId, shownTask) : null
  const known = !!id && store.chats.some((chat) => chat.id === id)
  // An empty chat lists what needs you in full; once it has a conversation, one card above the message box does.
  const started = !!id && !!store.chats.find((chat) => chat.id === id)?.sessionId
  // A read that failed or was dropped by a reconnect would leave the home on Loading… for good: read again until it lands.
  useEffect(() => {
    if (!online || !shownTask || known) return
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const retry = () => {
      timer = setTimeout(() => {
        void runtime.current
          .refresh(computerId, new Set([shownTask]))
          .catch(() => {})
          .then(() => {
            if (alive) retry()
          })
      }, CHAT_RETRY_MS)
    }
    retry()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [computerId, online, shownTask, known])
  return (
    <>
      {known && info ? (
        <ChatView
          key={id}
          id={id}
          ramu={{
            right,
            // With topic tabs, their Ramu tab already says where this is; the header names the host instead.
            ...(tabs && hostName ? { title: hostName } : {}),
            above: (
              <>
                {tabs}
                {topic || !started || !shownTask ? null : <HomeDecision computerId={computerId} taskId={shownTask} />}
                {topic ? null : <HomeLive />}
                {viewer || !shownTask ? null : <ChoreSteps computerId={computerId} taskId={shownTask} />}
              </>
            ),
          }}
        />
      ) : (
        <Screen>
          <Header back={false} align="left" title={say('Ramu')} right={right} />
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl }}>
            <T tone="muted" accessibilityRole="text" style={{ textAlign: 'center' }}>
              {!online ? say('Host is offline') : error ? error : say('Loading…')}
            </T>
          </View>
        </Screen>
      )}
      <HostSheet open={hostsOpen} onClose={() => setHostsOpen(false)} />
    </>
  )
}

/** The chat's newest chore steps not undone yet, each with Undo, so a tidy-up is one tap from reversed. */
function ChoreSteps({ computerId, taskId }: { computerId: string; taskId: string }) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const runtime = useRef(store)
  runtime.current = store
  const [steps, setSteps] = useState<ChoreStep[]>([])
  const [undoing, setUndoing] = useState<string | null>(null)
  const read = useCallback(
    () =>
      runtime.current
        .invoke(computerId, 'chores.steps', taskId)
        .then(setSteps)
        .catch(() => {}),
    [computerId, taskId],
  )
  // Read only while the chat is on screen.
  useFocusEffect(
    useCallback(() => {
      void read()
      const timer = setInterval(() => void read(), STEPS_REFRESH_MS)
      return () => clearInterval(timer)
    }, [read]),
  )
  const recent = steps.filter((step) => !step.undone).slice(0, RECENT_STEPS)
  if (!recent.length) return null
  const undo = (step: ChoreStep) => {
    tap()
    setUndoing(step.id)
    void store
      .invoke(computerId, 'chores.undo', step.id)
      .then(read)
      .catch((reason: unknown) => showError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => setUndoing(null))
  }
  return (
    <View accessibilityLabel={say('Recent chores')} style={{ paddingHorizontal: space.l, paddingBottom: space.xs }}>
      {recent.map((step) => (
        <View key={step.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 32 }}>
          <T size={font.caption} tone="soft" numberOfLines={1} style={{ flex: 1 }}>
            {step.why}
          </T>
          <T size={font.caption} tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
            {`${
              step.kind === 'trash'
                ? step.count === 1
                  ? say('1 item to the trash')
                  : say('{0} items to the trash', { 0: step.count })
                : step.count === 1
                  ? say('1 file backed up')
                  : say('{0} files backed up', { 0: step.count })
            } · ${ago(step.at)}`}
          </T>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${say('Undo')}: ${step.why}`}
            disabled={undoing !== null || !store.isOnline(computerId)}
            hitSlop={8}
            onPress={() => undo(step)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32 }}
          >
            <Undo2 size={14} color={c.accent} />
            <T size={font.caption} weight="600" tone="accent">
              {say('Undo')}
            </T>
          </Pressable>
        </View>
      ))}
    </View>
  )
}
