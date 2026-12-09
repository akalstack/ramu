import { useCallback, useEffect, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import type { ChoreStep, RamuChatInfo, RamuTopic } from '@ramu/shared/types'
import { Archive, Ellipsis, Settings2, Trash2, Undo2 } from '../icons'
import { ago, useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { font, space, useTheme } from '../theme'
import { ChatView } from '../app/chat/[id]/index'
import { HomeDecision } from './HomeDecision'
import { MorningBriefSheet, morningBriefButton, useMorningBrief } from './MorningBrief'
import { Header, HeaderButton, Screen } from './Screen'
import { T } from './ui'
import { ActivityPill } from './ActivityPill'
import { EVERYTHING } from '../runtime/ramuTopics'
import { ramuChatRoute } from '../runtime/ramuHosts'
import { OpenTopic } from './Transcript'
import { closeTopic, TopicSettingsSheet } from './TopicSheets'
import { MainChatSheet } from './MainChatSheet'
import { RamuThreads } from './RamuThreads'
import { RamuFollowUps } from './RamuFollowUps'
import { ConversationState } from './ConversationState'
import { ramuChatLoad } from '../runtime/conversationOpen'

/** Undo offers the newest few steps; older ones stay recoverable from the Ramu folder's trash. */
const RECENT_STEPS = 3
/** The host does not announce new chore steps, so one the chat just took shows within a few seconds. */
const STEPS_REFRESH_MS = 5_000
/** The host announces no topic change to the phone, so a topic's settings are read again this often while it is open. */
const TOPIC_REFRESH_MS = 15_000
const CHAT_RETRY_MS = 5_000
/** Each host's main chat as last read, so reopening Ramu shows the chat the phone holds while the host is asked again. */
const knownChats = new Map<string, RamuChatInfo>()

/**
 * One of Ramu's chats on one host, opened from Ramu's list: the main chat (the host makes it on first ask, and again if
 * it was deleted) or a topic. It is a thread like any other, drawn by the thread screen with Ramu's header, and what is
 * running and chore steps above its message box.
 */
export function RamuChat({
  computerId,
  chatKey,
  openDetails = false,
}: {
  computerId: string
  chatKey: string
  /** A topic + just made opens with its details on the name. */
  openDetails?: boolean
}) {
  const say = useSay()
  const router = useRouter()
  const store = useStore()
  const runtime = useRef(store)
  runtime.current = store
  const online = store.isOnline(computerId)
  const status = store.computers.find((pc) => pc.id === computerId)?.status
  const [info, setInfo] = useState<RamuChatInfo | null>(() => knownChats.get(computerId) ?? null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [topics, setTopics] = useState<RamuTopic[] | null>(null)
  const topicId = chatKey === EVERYTHING ? null : chatKey
  const [editingId, setEditingId] = useState<string | null>(null)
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
  const topic = topics?.find((entry) => entry.id === topicId) ?? null
  // A topic's chat streams in with the host's threads once it is read, like the main chat.
  useEffect(() => {
    if (topic) void runtime.current.refresh(computerId, new Set([topic.taskId])).catch(() => {})
  }, [computerId, topic])
  // The chat is read once the host answers; what the phone holds of its thread shows at once, and the rest streams in
  // with the host's other threads.
  const take = useCallback(
    (chat: RamuChatInfo) => {
      knownChats.set(computerId, chat)
      setInfo(chat)
      return runtime.current.refresh(computerId, new Set([chat.taskId])).catch(() => {})
    },
    [computerId],
  )
  useEffect(() => {
    if (!online) return
    let alive = true
    setError(null)
    void runtime.current
      .invoke(computerId, 'ramuChat.get')
      .then((chat) => (alive ? take(chat) : undefined))
      .catch((reason: unknown) => alive && setError(reason instanceof Error ? reason.message : String(reason)))
    return () => {
      alive = false
    }
  }, [computerId, online, take, attempt])
  const viewer = store.computers.find((pc) => pc.id === computerId)?.access === 'viewer'
  const hostName = store.computers.find((pc) => pc.id === computerId)?.name ?? ''
  const closeThis = closeTopic(store, say, computerId, () => {
    setEditingId(null)
    router.back()
  })
  const [detailsShown, setDetailsShown] = useState(false)
  const [mainMenu, setMainMenu] = useState(false)
  const brief = useMorningBrief(computerId)
  const [briefOpen, setBriefOpen] = useState(false)
  useEffect(() => {
    if (!openDetails || detailsShown || !topic) return
    setDetailsShown(true)
    setEditingId(topic.id)
  }, [openDetails, detailsShown, topic])
  const right =
    topic && !viewer ? (
      <HeaderButton
        actionId="ramu-topic-settings"
        icon={Settings2}
        label={say('Topic details')}
        systemIcon="slider.horizontal.3"
        onPress={() => setEditingId(topic.id)}
      />
    ) : !topicId && info ? (
      <>
        {/* The morning brief lives in the main chat only, never in a topic or in Needs you. */}
        {morningBriefButton(brief, say, () => setBriefOpen(true))}
        {/* The main chat's own menu, as its long-press in the list has it: Rename, Mark read, Clear, Copy link. */}
        <HeaderButton
          actionId="ramu-main-chat-menu"
          icon={Ellipsis}
          label={say('Main chat options')}
          systemIcon="ellipsis.circle"
          onPress={() => setMainMenu(true)}
        />
      </>
    ) : null
  // A "Moved to the topic" line opens that topic, once the host still lists it.
  const openTopic = useCallback(
    (id: string) => {
      if (!topics?.some((entry) => entry.id === id)) return false
      if (id !== topicId) router.push(ramuChatRoute(id, computerId))
      return true
    },
    [computerId, router, topicId, topics],
  )
  const editing = topics?.find((entry) => entry.id === editingId) ?? null
  // A topic waits for the host's list rather than showing the main chat meanwhile.
  const shownTask = topicId ? topic?.taskId : info?.taskId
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
        <OpenTopic.Provider value={openTopic}>
          <ChatView
            key={id}
            id={id}
            ramu={{
              right,
              pills: (
                <>
                  {/* What else needs the person leads the row, as one chip that opens that thread. */}
                  {topic || !started || !shownTask ? null : <HomeDecision computerId={computerId} taskId={shownTask} />}
                  <RamuThreads computerId={computerId} topic={topic} topics={topics ?? []} />
                  <RamuFollowUps computerId={computerId} taskId={shownTask} />
                  {viewer || !shownTask ? null : <ChoreSteps computerId={computerId} taskId={shownTask} />}
                </>
              ),
              title: topic
                ? topic.icon?.trim()
                  ? `${topic.icon.trim()} ${topic.title}`
                  : topic.title
                : info?.name || say('Ramu'),
            }}
          />
        </OpenTopic.Provider>
      ) : (
        <Screen>
          <Header align="left" title={topic?.title ?? (topicId ? '' : info?.name || say('Ramu'))} right={right} />
          {online && topicId && topics && !topic ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl }}>
              <T tone="text2" accessibilityRole="text" style={{ textAlign: 'center' }}>
                {say('This topic was closed.')}
              </T>
            </View>
          ) : (
            <ConversationState
              state={ramuChatLoad(status, error)}
              error={error}
              hostName={hostName}
              onRetry={() => setAttempt((n) => n + 1)}
            />
          )}
        </Screen>
      )}
      {topicId ? null : (
        <MorningBriefSheet computerId={computerId} brief={brief} open={briefOpen} onClose={() => setBriefOpen(false)} />
      )}
      <MainChatSheet
        chat={mainMenu && info ? { computerId, taskId: info.taskId, ...(info.name ? { name: info.name } : {}) } : null}
        onClose={() => setMainMenu(false)}
        onSaved={() =>
          void runtime.current
            .invoke(computerId, 'ramuChat.get')
            .then(take)
            .catch(() => {})
        }
      />
      <TopicSettingsSheet
        topic={editing}
        computerId={computerId}
        onClose={() => setEditingId(null)}
        focusName={openDetails}
        onSaved={() => void readTopics()}
        onCloseTopic={closeThis}
      />
    </>
  )
}

/**
 * The chat's newest chore steps not undone yet, each a chip in the row above the message box with Undo at its end, so
 * a tidy-up is one tap from reversed and the tray stays one line high.
 */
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
    setUndoing(step.id)
    void store
      .invoke(computerId, 'chores.undo', step.id)
      .then(read)
      .catch((reason: unknown) => showError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => setUndoing(null))
  }
  const amount = (step: ChoreStep) =>
    step.kind === 'trash'
      ? step.count === 1
        ? say('1 item to the trash')
        : say('{0} items to the trash', { 0: step.count })
      : step.count === 1
        ? say('1 file backed up')
        : say('{0} files backed up', { 0: step.count })
  return (
    <>
      {recent.map((step) => (
        <ActivityPill
          key={step.id}
          icon={step.kind === 'trash' ? Trash2 : Archive}
          label={amount(step)}
          accessibilityLabel={`${step.why}: ${amount(step)} · ${ago(step.at)}`}
          trailing={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${say('Undo')}: ${step.why}`}
              disabled={undoing !== null || !store.isOnline(computerId)}
              hitSlop={{ top: 8, bottom: 8, left: 2, right: 4 }}
              onPress={() => undo(step)}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                height: 28,
                paddingLeft: 2,
                paddingRight: space.s,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <Undo2 size={13} color={c.accent} />
              <T size={font.caption} weight="600" tone="accent">
                {say('Undo')}
              </T>
            </Pressable>
          }
        />
      ))}
    </>
  )
}
