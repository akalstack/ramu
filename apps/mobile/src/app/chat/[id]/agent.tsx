import { useEffect, useMemo, useRef, useState } from 'react'
import type { LegendListRef } from '@legendapp/list/react-native'
import { Alert, Platform, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useSharedValue } from 'react-native-reanimated'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { History, MessageSquareOff, Square, SquareTerminal, WifiOff } from '../../../icons'
import { translate } from '@ramu/shared/i18n'
import {
  helperConversation,
  helperThread,
  pendingTaskMessage,
  stillPending,
  withPendingMessages,
  type PendingTaskMessage,
} from '@ramu/shared/chat/agentTasks'
import {
  helperActions,
  helperActive,
  helperMessageNotice,
  helperModelLabel,
  helperStatusLabel,
  type HelperNoticeReason,
} from '@ramu/shared/chat/helperPresentation'
import { font, radius, space, useTheme } from '../../../theme'
import { useChat, useStore } from '../../../runtime/store'
import { transcript } from '../../../runtime/transcript'
import { foldTurns } from '../../../runtime/turns'
import { canWriteHost, VIEW_ONLY_WRITE_NOTICE } from '../../../runtime/viewerAccess'
import { Header, HeaderButton, PageKeyboardLegendList, Screen } from '../../../components/Screen'
import { ComposerDock, KeyboardLift, useKeyboardHeight } from '../../../components/Keyboard'
import { FOLLOW_END_THRESHOLD, useSendScroll } from '../../../components/sendScroll'
import { BottomFade, Glass } from '../../../components/Glass'
import { Composer } from '../../../components/Composer'
import { RowsConversation } from '../../../components/openRows'
import { TranscriptItemView } from '../../../components/Transcript'
import { Button, T, type Icon } from '../../../components/ui'
import { useEarlierRead } from '../../../runtime/useEarlierRead'
import type { Chat, TranscriptItem } from '../../../runtime/types'

/** The newest report of one helper among the thread's agent cards, so the screen follows it as it works. */
function helperOf(chat: Chat, agentId: string) {
  for (let index = chat.items.length - 1; index >= 0; index--) {
    const item = chat.items[index]!
    if (item.kind !== 'agents') continue
    const task = item.agents.find((entry) => (entry.agentId ?? entry.id) === agentId)
    if (task) return { ...task, agentId }
  }
  return undefined
}

const NOTICE_ICONS: Record<HelperNoticeReason, Icon> = {
  command: SquareTerminal,
  recovered: History,
  offline: WifiOff,
  unsupported: MessageSquareOff,
}

const RowSeparator = () => <View style={{ height: space.m + 2 }} />

/**
 * One sub-agent on a screen of its own, drawn as a thread is: its task as the first message, then its messages, thoughts
 * and tool calls in the thread's own turns, folding into its summary row when it is done, and the thread's message box to
 * talk to it through the main agent. Stop is in the bar.
 */
export default function AgentScreen() {
  const { id, agent } = useLocalSearchParams<{ id: string; agent: string }>()
  const chat = useChat(id)
  const store = useStore()
  const router = useRouter()
  const latestStore = useRef(store)
  latestStore.current = store
  const { c } = useTheme()
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardHeight()
  const say = (text: string, values?: Record<string, string | number>) => translate(store.language, text, values)
  const task = chat && agent ? helperOf(chat, agent) : undefined
  // Sending goes to the end and follows from there, as in the thread (see `useSendScroll`).
  const list = useRef<LegendListRef>(null)
  const sentRows = useRef(0)
  const [composerHeight, setComposerHeight] = useState(96)
  const endInset = useSharedValue(96 + space.s)
  const ios = Platform.OS === 'ios'
  const keyboardSlack = ios ? Math.max(0, insets.bottom - space.s) : -space.s
  const sendScroll = useSendScroll(list, { inset: endInset, keyboardHeight: keyboard.height, keyboardSlack }, sentRows)
  // The thread's rows are rebuilt whenever its events change, so its own conversation is read again with them.
  const conversation = useMemo(
    () => (chat?.sessionId && task ? helperConversation(store.eventsOf(chat.computerId, chat.sessionId), task) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes when the thread's rows or this helper change; the events it reads are current as of that run
    [chat?.items, chat?.computerId, chat?.sessionId, task?.agentId, task?.status],
  )
  // An agent begun before the turns held here has its first steps there.
  const started = useMemo(
    () =>
      !!task &&
      (!task.toolUseId ||
        !chat?.sessionId ||
        store
          .eventsOf(chat.computerId, chat.sessionId)
          .some((event) => event.kind === 'tool-use' && event.toolUseId === task.toolUseId)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as the conversation: the events it reads are current as of that run
    [conversation, task?.toolUseId, chat?.computerId, chat?.sessionId],
  )
  useEarlierRead(chat, !started)
  // Shown as sent while it is on its way, as the thread's messages are.
  const [pending, setPending] = useState<PendingTaskMessage[]>([])
  useEffect(() => {
    const left = pending.filter((entry) => entry.agentId !== agent || stillPending(conversation, entry))
    if (left.length < pending.length) setPending(left)
  }, [conversation, pending, agent])
  // At work until it ends; an unreachable host leaves it as last known, as the thread's turn is.
  const live = !!task && helperActive(task)
  const status = !task ? 'stopped' : live ? 'running' : task.status === 'running' ? 'stopped' : task.status
  const rows = useMemo<TranscriptItem[]>(
    () =>
      task
        ? foldTurns(
            transcript(helperThread(withPendingMessages(conversation, pending, agent), task, status)),
            live,
            false,
            (text, values) => translate(store.language, text, values),
          )
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on the fields of the helper its thread reads
    [
      conversation,
      pending,
      agent,
      live,
      status,
      task?.prompt,
      task?.summary,
      task?.error,
      task?.endedAt,
      store.language,
    ],
  )
  if (!chat || !task)
    return (
      <Screen>
        <Header title={say('Agent')} subtitle={chat?.title ?? ' '} />
        {chat ? (
          <T tone="text2" style={{ padding: space.l }}>
            {say('This agent is no longer in the thread.')}
          </T>
        ) : null}
      </Screen>
    )
  sentRows.current = rows.filter((row) => row.kind === 'user').length
  const online = store.isOnline(chat.computerId)
  const host = store.computers.find((entry) => entry.id === chat.computerId)
  const viewOnly = host?.access === 'viewer'
  const writable = () => canWriteHost(latestStore.current.computers.find((entry) => entry.id === chat.computerId))
  const actions = helperActions(task, online)
  const working = online && helperActive(task)
  const command = task.taskType === 'local_bash'
  const notice = helperMessageNotice(task)
  // The newest step of a helper at work is live, as in the thread: its group names what it is doing now.
  const newest = rows.at(-1)
  const liveRow =
    working && newest && ['thinking', 'text', 'tool', 'tools'].includes(newest.kind) ? newest.id : undefined
  // Time and Copy under each turn's last reply once that turn has ended, as in the thread.
  const footers = new Map<string, Extract<TranscriptItem, { kind: 'text' }>>()
  let nextIsUser = true
  for (
    let index = (working ? rows.findLastIndex((row) => row.kind === 'user') : rows.length) - 1;
    index >= 0;
    index--
  ) {
    const row = rows[index]!
    if (row.kind === 'user') nextIsUser = true
    else if (row.kind === 'text') {
      if (nextIsUser) footers.set(row.id, row)
      nextIsUser = false
    }
  }
  // What it runs on, beside its state; no tool or token counts, as the thread's own turns show none.
  const subtitle = [
    `${!online ? `${say('Last known')} · ` : ''}${say(helperStatusLabel(task))}`,
    helperModelLabel(task, say),
  ]
    .filter(Boolean)
    .join(' · ')
  const stop = () =>
    writable() &&
    chat.sessionId &&
    Alert.alert(command ? say('Stop this command?') : say('Stop this agent?'), say('The main thread keeps going.'), [
      { text: say('Cancel'), style: 'cancel' },
      {
        text: say('Stop'),
        style: 'destructive',
        onPress: () =>
          writable() &&
          void latestStore.current
            .invoke(chat.computerId, 'agent.stopTask', chat.sessionId!, task.agentId)
            .catch((error) => Alert.alert(say('Could not stop'), String(error))),
      },
    ])
  const send = async (text: string) => {
    const words = text.trim()
    if (!writable() || !words || !chat.sessionId) return false
    const message = pendingTaskMessage(conversation, pending, task.agentId, words, Date.now())
    sendScroll.toEnd()
    setPending((current) => [...current, message])
    try {
      await latestStore.current.invoke(chat.computerId, 'agent.messageTask', chat.sessionId, task.agentId, words)
    } catch (error) {
      setPending((current) => current.filter((entry) => entry !== message))
      Alert.alert(say('Could not send'), error instanceof Error ? error.message : String(error))
      return false
    }
  }
  return (
    <Screen>
      <Header
        title={task.name}
        subtitle={subtitle}
        right={
          actions.canStop && !viewOnly ? (
            <HeaderButton
              icon={Square}
              label={command ? say('Stop command') : say('Stop agent')}
              systemIcon="stop.fill"
              actionId="stop-agent"
              onPress={stop}
            />
          ) : null
        }
      />
      <View style={{ flex: 1 }}>
        <RowsConversation.Provider value={`${chat.id}:agent:${agent}`}>
          <PageKeyboardLegendList
            ref={list}
            data={rows}
            keyExtractor={(item) => item.id}
            extraData={liveRow}
            renderItem={({ item }) => (
              <TranscriptItemView
                item={item}
                // A helper still at work after the thread's own turn ended can have its command moved too.
                chat={working && chat.status !== 'running' ? { ...chat, status: 'running' } : chat}
                meta={{ streaming: item.id === liveRow, footer: footers.get(item.id) }}
              />
            )}
            contentInsetEndAdjustment={endInset}
            keyboardOffset={keyboardSlack}
            keyboardLiftBehavior="whenAtEnd"
            contentInsetAdjustmentBehavior="automatic"
            estimatedItemSize={160}
            initialScrollAtEnd
            alignItemsAtEnd
            maintainScrollAtEnd={{
              animated: false,
              on: { dataChange: true, itemLayout: true, footerLayout: true, layout: true },
            }}
            maintainScrollAtEndThreshold={FOLLOW_END_THRESHOLD}
            ItemSeparatorComponent={RowSeparator}
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: space.l }}
            ListHeaderComponent={
              task.recoveryError ? (
                <T tone="text2" style={{ paddingBottom: space.m + 2 }}>
                  {task.recoveryError}
                </T>
              ) : null
            }
            ListEmptyComponent={
              working ? null : (
                <T tone="text2">
                  {command ? say('This command left no output.') : say('This agent left no transcript.')}
                </T>
              )
            }
          />
        </RowsConversation.Provider>
        <KeyboardLift keyboard={keyboard}>
          <BottomFade height={composerHeight * 0.75} color={c.page} />
          <ComposerDock
            onLayout={(event) => {
              setComposerHeight(event.nativeEvent.layout.height)
              endInset.set(event.nativeEvent.layout.height + space.s)
            }}
          >
            {/* The message box keeps its own room at the sides, as in the thread. */}
            <View style={{ gap: space.s }}>
              {viewOnly ? <DockNote>{VIEW_ONLY_WRITE_NOTICE[store.language]}</DockNote> : null}
              {chat.sessionId && actions.canMessage ? (
                // The thread's own composer, as the aside's: words only, since they reach the agent through the thread's.
                <Composer
                  computerId={chat.computerId}
                  scope={chat.taskId || undefined}
                  draftKey={`${chat.computerId}:agent:${chat.sessionId}:${task.agentId}`}
                  running={false}
                  textOnly
                  model={{ provider: task.provider ?? chat.provider, model: task.model ?? chat.model, effort: '' }}
                  onModel={() => {}}
                  onSend={(text) => send(text)}
                  onClearing={(by) => void sendScroll.boxShrinks(by)}
                  placeholder={say('Message {0}', { 0: task.name })}
                />
              ) : (
                <DockNote
                  icon={NOTICE_ICONS[notice.reason]}
                  action={
                    notice.action === 'Reconnect'
                      ? { label: say('Reconnect'), onPress: () => store.retry(chat.computerId) }
                      : notice.action === 'Open main thread'
                        ? {
                            label: say('Open main thread'),
                            onPress: () =>
                              router.canGoBack()
                                ? router.back()
                                : router.replace({ pathname: '/chat/[id]', params: { id: chat.id } }),
                          }
                        : undefined
                  }
                >
                  {say(notice.text)}
                </DockNote>
              )}
            </View>
          </ComposerDock>
        </KeyboardLift>
      </View>
    </Screen>
  )
}

/**
 * A note in the message box's place, with its shape and material so the screen's end does not look empty: why there is
 * no box, and the next step where there is one.
 */
function DockNote({
  children,
  icon: NoteIcon,
  action,
}: {
  children: string
  icon?: Icon
  action?: { label: string; onPress: () => void }
}) {
  const { c } = useTheme()
  return (
    <Glass
      radius={radius.xl}
      style={{
        marginHorizontal: space.s + 2,
        minHeight: 52,
        paddingVertical: space.s,
        paddingLeft: space.m + 2,
        paddingRight: action ? space.s : space.m + 2,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.m,
      }}
    >
      <View
        accessible
        accessibilityRole="text"
        accessibilityLiveRegion="polite"
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.s + 2 }}
      >
        {NoteIcon ? <NoteIcon size={16} color={c.text2} /> : null}
        <T tone="text2" size={font.control} style={{ flex: 1 }}>
          {children}
        </T>
      </View>
      {action ? <Button kind="secondary" title={action.label} size="sm" onPress={action.onPress} /> : null}
    </Glass>
  )
}
