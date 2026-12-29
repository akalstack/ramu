import { arrivedIds } from '../../../runtime/messageUploads'
import { useEffect, useRef, useState } from 'react'
import type { LegendListRef } from '@legendapp/list/react-native'
import { useThreadAsides } from '../../../runtime/useThreadAsides'
import { asideSeenKey } from '@ramu/shared/chat/asideMark'
import { Alert, Platform, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useSharedValue } from 'react-native-reanimated'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { asideExchange, withQuote } from '@ramu/shared/chat/asideDraft'
import { Quote, Trash2, X } from '../../../icons'
import { translate } from '@ramu/shared/i18n'
import { font, space, useTheme } from '../../../theme'
import { useChat, useLatestStore, useStore } from '../../../runtime/store'
import { returnUnsent } from '../../../runtime/unsentDraft'
import { takeAside } from '../../../runtime/asideQuestion'
import { canWriteHost, VIEW_ONLY_WRITE_NOTICE } from '../../../runtime/viewerAccess'
import {
  questionCount,
  quotedQuestion,
  sideChat,
  withPendingQuestion,
  type PendingQuestion,
} from '../../../runtime/sideChat'
import { Header, HeaderButton, PageKeyboardLegendList, Screen } from '../../../components/Screen'
import { ComposerDock, KeyboardLift, useKeyboardHeight } from '../../../components/Keyboard'
import { Markdown } from '../../../components/Markdown'
import { Shimmer } from '../../../components/Motion'
import { UserBubble, ChatReferences } from '../../../components/Transcript'
import { Button, IconButton, T } from '../../../components/ui'
import { Composer, type ModelChoice } from '../../../components/Composer'
import { FOLLOW_END_THRESHOLD, useSendScroll } from '../../../components/sendScroll'
import { showError } from '../../../runtime/toast'

const RowSeparator = () => <View style={{ height: space.m + 2 }} />

/**
 * One side chat per thread, like Claude's /btw: ask about the work without interrupting it (the agent never sees these),
 * keep asking in the same conversation, and clear it with the trash button when done.
 */
export default function AsideScreen() {
  const {
    id,
    quote: quoteParam,
    from,
  } = useLocalSearchParams<{
    id: string
    quote?: string
    from?: 'user' | 'assistant'
  }>()
  // Opened from a long-pressed message: the next question is about that passage.
  const [pendingQuote, setPendingQuote] = useState(quoteParam ?? '')
  const chat = useChat(id)
  const store = useStore()
  const router = useRouter()
  const latestStore = useRef(store)
  latestStore.current = store
  const { c } = useTheme()
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardHeight()
  // The list keeps its end above the message box and the keyboard itself, as the thread's transcript does.
  const endInset = useSharedValue(96 + space.s)
  const keyboardSlack = Platform.OS === 'ios' ? Math.max(0, insets.bottom - space.s) : -space.s
  // Sending goes to the end and follows from there, as in the thread (see `useSendScroll`).
  const list = useRef<LegendListRef>(null)
  const sentRows = useRef(0)
  const sendScroll = useSendScroll(list, { inset: endInset, keyboardHeight: keyboard.height, keyboardSlack }, sentRows)
  const [busy, setBusy] = useState(false)
  // Shown as asked while it is on its way, as a thread's messages are.
  const [asking, setAsking] = useState<PendingQuestion | null>(null)
  const currentStore = useLatestStore()
  const setDraft = store.setDraft
  // A model and login picked here with the thread's own picker; until then the thread's choice (or Settings' model for
  // asides) answers. It lasts while this screen is open, so a follow-up keeps it.
  const [picked, setPicked] = useState<ModelChoice | null>(null)
  const computerId = chat?.computerId,
    sessionId = chat?.sessionId
  const say = (text: string) => translate(store.language, text)

  const { asides, load } = useThreadAsides(computerId, sessionId ?? undefined)
  // What this screen shows counts as seen, so the thread's Aside mark stops saying an answer is new.
  useEffect(() => {
    if (computerId && sessionId && asides.length)
      store.setDraft(asideSeenKey(computerId, sessionId), String(Date.now()))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [asides] by design; setDraft keeps one identity
  }, [asides, computerId, sessionId])

  // Let go once the host has it, so clearing the side chat never brings it back.
  useEffect(() => {
    setAsking((current) => (current && questionCount(sideChat(asides).messages) > current.after ? null : current))
  }, [asides])
  const boxKey = `${computerId}:aside:${sessionId}`
  const askNow = useRef<(question: string) => Promise<unknown>>(async () => {})
  const ready = !!chat && !!sessionId
  useEffect(() => {
    const question = ready ? takeAside(id) : undefined
    if (!question) return
    // The thread's message box has already let it go, so a failure leaves it in this one.
    void askNow.current(question).then((sent) => {
      if (sent === false)
        returnUnsent(
          boxKey,
          { text: question, attachments: [], context: [], mentions: [] },
          () => currentStore().drafts,
          setDraft,
        )
    })
  }, [ready, id, boxKey, currentStore, setDraft])

  // While the thread loads, the bar already has its final shape (title, subtitle and Clear), so nothing in it moves or
  // pops in when the side chat arrives.
  if (!chat || !sessionId)
    return (
      <Screen>
        <Header
          title={say('Side questions')}
          subtitle={chat?.title ?? ' '}
          right={
            <HeaderButton
              icon={Trash2}
              label={say('Clear side conversation')}
              systemIcon="trash"
              actionId="clear-side-chat"
              disabled
            />
          }
        />
      </Screen>
    )
  const viewOnly = store.computers.find((host) => host.id === chat.computerId)?.access === 'viewer'
  const writable = () => canWriteHost(latestStore.current.computers.find((host) => host.id === chat.computerId))
  const { messages, waiting, continueId } = withPendingQuestion(sideChat(asides), asking)
  sentRows.current = messages.filter((message) => message.role === 'user').length
  // Only the latest answer can be asked again, as the question it failed on is the one still open.
  const retry = () => {
    if (!writable() || !sessionId || !continueId) return
    sendScroll.toEnd()
    void latestStore.current
      .invoke(chat.computerId, 'aside.retry', sessionId, continueId)
      .then(load)
      .catch((error) => Alert.alert(say('Could not try again'), String(error)))
  }
  // The model waiting in the thread's composer for its next message, as the desktop's aside follows the thread's pick.
  const pending = (() => {
    const stored = store.drafts?.[`${chat.computerId}:chat:${chat.taskId || chat.id}:model`]
    try {
      const model = stored ? (JSON.parse(stored) as ModelChoice) : null
      return model && typeof model.provider === 'string' ? model : null
    } catch {
      return null
    }
  })()
  const thread: ModelChoice = pending ?? {
    provider: chat.provider,
    model: chat.model,
    effort: chat.effort,
    settings: chat.settings,
  }
  const chosen = picked ?? pending
  const ask = async (text: string, attachments: string[] = []) => {
    const question = text.trim() || (attachments.length ? say('What is in the attached files?') : '')
    if (!writable() || !question || busy) return false
    setBusy(true)
    sendScroll.toEnd()
    const quote = pendingQuote
    setPendingQuote('')
    setAsking({
      text: question,
      at: Date.now(),
      after: questionCount(sideChat(asides).messages),
      ...(quote ? { quote } : {}),
    })
    try {
      // It goes whole, once its files are on the host.
      const files = await arrivedIds(attachments)
      // Read again, since a question asked as this opens may come before the side chat has loaded.
      const known = await load()
      // Asked before the side chat had loaded: the older messages arrive above it, so its end is found again.
      if (!asides.length && known.length) sendScroll.toEnd()
      const chatNow = sideChat(known)
      const latest = known.find((aside) => aside.id === chatNow.continueId)
      setAsking((current) => current && { ...current, after: questionCount(chatNow.messages) })
      // The first question carries its quote natively; later ones continue the same aside with the quote inline.
      await store.invoke(
        chat.computerId,
        'aside.ask',
        sessionId,
        latest?.id ?? null,
        latest ? latest.quote : quote,
        latest ? latest.quoteFrom : (from ?? 'assistant'),
        latest ? quotedQuestion(question, quote) : question,
        undefined,
        {
          ...(chosen
            ? {
                model: {
                  provider: chosen.provider,
                  model: chosen.model,
                  effort: (chosen.effort || null) as import('@ramu/shared/types').ReasoningEffort | null,
                  ...(chosen.settings?.accountId ? { accountId: chosen.settings.accountId } : {}),
                },
              }
            : {}),
          ...(files.length ? { attachmentIds: files } : {}),
        },
      )
      // The host has it: a failed read only leaves it shown as asked until the next one.
      await load().catch(() => {})
    } catch (error) {
      setAsking(null)
      setPendingQuote((current) => current || quote)
      Alert.alert(say('Could not ask'), error instanceof Error ? error.message : String(error))
      return false
    } finally {
      setBusy(false)
    }
  }
  askNow.current = ask
  const clear = () => {
    if (!writable() || !asides.length) return
    Alert.alert(say('Clear side conversation?'), say('The thread itself is not affected.'), [
      { text: say('Cancel'), style: 'cancel' },
      {
        text: say('Clear'),
        style: 'destructive',
        onPress: () => {
          if (!writable()) return
          const ids = asides.map((aside) => aside.id)
          void Promise.all(
            ids.map((asideId) => latestStore.current.invoke(chat.computerId, 'aside.delete', sessionId, asideId)),
          )
            .then(load)
            .catch((error) => showError(error, { again: true }))
        },
      },
    ])
  }
  // The question and its answer go into the thread's message, as on the desktop; back in the thread they can be
  // trimmed before sending, and nothing is sent.
  const addToMessage = (index: number) => {
    const key = `${chat.computerId}:chat:${chat.taskId || chat.id}`
    const exchange = asideExchange(messages[index - 1]?.text ?? '', messages[index]?.text ?? '')
    latestStore.current.setDraft(key, withQuote(currentStore().drafts[key] ?? '', exchange))
    if (router.canGoBack()) router.back()
    else router.replace({ pathname: '/chat/[id]', params: { id: chat.id } })
  }
  const quoteBlock = (text: string, lines = 6) => (
    <View style={{ borderLeftWidth: 2, borderLeftColor: c.line2, paddingLeft: space.m }}>
      <T size={font.control} tone="text2" numberOfLines={lines}>
        {text}
      </T>
    </View>
  )
  return (
    <Screen>
      <Header
        title={say('Side questions')}
        subtitle={chat.title}
        right={
          viewOnly ? null : (
            // Always in the bar, usable once there is something to clear, rather than appearing with the first answer.
            <HeaderButton
              icon={Trash2}
              label={say('Clear side conversation')}
              systemIcon="trash"
              actionId="clear-side-chat"
              disabled={!messages.length}
              onPress={clear}
            />
          )
        }
      />
      <View style={{ flex: 1 }}>
        <PageKeyboardLegendList
          ref={list}
          data={messages}
          keyExtractor={(m) => m.id}
          renderItem={({ item: m, index }) =>
            m.role === 'user' ? (
              <View style={{ gap: space.s, alignItems: 'flex-end' }}>
                {m.quote ? <View style={{ alignSelf: 'stretch' }}>{quoteBlock(m.quote, 4)}</View> : null}
                {/* The thread's own message bubble, so a side question reads as a message in the thread does. */}
                <UserBubble text={m.text} chat={chat} />
              </View>
            ) : m.error ? (
              <View style={{ gap: space.xs, alignItems: 'flex-start' }}>
                <T tone="bad">{m.text}</T>
                {!viewOnly && m === messages.at(-1) ? (
                  <Button kind="link" size="sm" title={say('Try again')} onPress={retry} />
                ) : null}
              </View>
            ) : (
              <View style={{ gap: space.s, alignItems: 'flex-start' }}>
                {chat ? (
                  <ChatReferences chat={chat}>
                    <Markdown text={m.text} />
                  </ChatReferences>
                ) : (
                  <Markdown text={m.text} />
                )}
                {viewOnly ? null : (
                  <Button
                    kind="ghost"
                    size="sm"
                    icon={Quote}
                    title={say('Add to message')}
                    accessibilityHint={say(
                      'Adds this question and answer to your message in the thread. Nothing is sent.',
                    )}
                    onPress={() => addToMessage(index)}
                  />
                )}
              </View>
            )
          }
          getItemType={(m) => m.role}
          contentInsetEndAdjustment={endInset}
          keyboardOffset={keyboardSlack}
          keyboardLiftBehavior="whenAtEnd"
          contentInsetAdjustmentBehavior="automatic"
          estimatedItemSize={120}
          initialScrollAtEnd
          alignItemsAtEnd
          // While the end is in view a new answer keeps it there; a reader scrolled up among older ones stays put.
          maintainScrollAtEnd={{
            animated: false,
            on: { dataChange: true, itemLayout: true, footerLayout: true, layout: true },
          }}
          maintainScrollAtEndThreshold={FOLLOW_END_THRESHOLD}
          ItemSeparatorComponent={RowSeparator}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: space.l }}
          ListEmptyComponent={
            <T size={font.control} tone="text2">
              {say('Ask about this thread without interrupting it. The agent never sees these.')}
            </T>
          }
          ListFooterComponent={
            waiting || viewOnly ? (
              <View style={{ gap: space.m, paddingTop: messages.length ? space.m : 0 }}>
                {waiting ? <Shimmer size={font.control}>{say('Thinking about your question')}</Shimmer> : null}
                {viewOnly ? <T tone="text2">{VIEW_ONLY_WRITE_NOTICE[store.language]}</T> : null}
              </View>
            ) : null
          }
        />
        <KeyboardLift keyboard={keyboard}>
          <ComposerDock onLayout={(event) => endInset.set(event.nativeEvent.layout.height + space.s)}>
            {/* The message box keeps its own room at the sides, as in the thread. */}
            <View style={{ gap: space.s }}>
              {pendingQuote ? (
                // The passage the next question is about, removable before sending.
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'flex-start',
                    gap: space.s,
                    paddingHorizontal: space.s * 2 + 2,
                  }}
                >
                  <View style={{ flex: 1 }}>{quoteBlock(pendingQuote, 3)}</View>
                  <IconButton icon={X} label={say('Remove quote')} size={28} onPress={() => setPendingQuote('')} />
                </View>
              ) : null}
              {/* The thread's own composer, with its files and its model and login picker, focused on the side question. */}
              <Composer
                computerId={chat.computerId}
                scope={chat.taskId || undefined}
                draftKey={boxKey}
                running={false}
                model={picked ?? thread}
                onModel={setPicked}
                onSend={(text, _mode, attachments) => ask(text, attachments)}
                onClearing={(by) => void sendScroll.boxShrinks(by)}
                placeholder={say(messages.length ? 'Ask a follow-up' : 'Ask a side question')}
              />
            </View>
          </ComposerDock>
        </KeyboardLift>
      </View>
    </Screen>
  )
}
